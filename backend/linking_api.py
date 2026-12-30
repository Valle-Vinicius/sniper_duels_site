import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import aiohttp
from aiohttp import web

from sniper_duels.services.accounts import (
    bio_contem_codigo,
    buscar_bio_roblox,
    buscar_usuario_roblox,
    ler_contas_vinculadas,
    salvar_vinculo,
)
from sniper_duels.services.profiles import buscar_perfil_sniper_duels


DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize"
DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token"
DISCORD_CURRENT_USER_URL = "https://discord.com/api/users/@me"
SESSION_COOKIE = "sniper_link_session"
OAUTH_STATE_COOKIE = "sniper_link_oauth_state"
SESSION_TTL_SECONDS = 12 * 60 * 60
OAUTH_STATE_TTL_SECONDS = 10 * 60
LINK_ATTEMPT_TTL_SECONDS = 15 * 60
LINK_START_COOLDOWN_SECONDS = 20
ROBLOX_USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_]{3,20}$")
MAX_REQUEST_SIZE = 8 * 1024


@dataclass(frozen=True)
class Settings:
    discord_client_id: str
    discord_client_secret: str
    session_secret: bytes
    public_url: str
    host: str = "127.0.0.1"
    port: int = 8765

    @property
    def origin(self) -> str:
        parsed = urlsplit(self.public_url)
        return f"{parsed.scheme}://{parsed.netloc}"

    @property
    def secure_cookies(self) -> bool:
        return urlsplit(self.public_url).scheme == "https"

    @property
    def redirect_uri(self) -> str:
        return f"{self.public_url.rstrip('/')}/api/auth/callback"


@dataclass(frozen=True)
class LinkAttempt:
    discord_id: str
    roblox_id: str
    roblox_username: str
    code: str
    expires_at: int


def load_settings(environ: dict[str, str] | None = None) -> Settings | None:

    values = os.environ if environ is None else environ
    required = (
        "DISCORD_OAUTH_CLIENT_ID",
        "DISCORD_OAUTH_CLIENT_SECRET",
        "LINKING_SESSION_SECRET",
        "LINKING_PUBLIC_URL",
    )
    missing = [key for key in required if not values.get(key)]
    if missing:
        print(
            "[Link API] Desativada: configure no .env "
            + ", ".join(missing)
            + "."
        )
        return None

    public_url = values["LINKING_PUBLIC_URL"].rstrip("/")
    parsed_url = urlsplit(public_url)
    if (
        parsed_url.scheme not in ("http", "https")
        or not parsed_url.netloc
        or parsed_url.username is not None
        or parsed_url.password is not None
        or parsed_url.query
        or parsed_url.fragment
    ):
        raise ValueError("LINKING_PUBLIC_URL precisa ser uma URL http(s) válida.")

    session_secret = values["LINKING_SESSION_SECRET"].encode("utf-8")
    if len(session_secret) < 32:
        raise ValueError(
            "LINKING_SESSION_SECRET precisa ter pelo menos 32 bytes."
        )

    try:
        port = int(values.get("LINKING_API_PORT", "8765"))
    except ValueError as error:
        raise ValueError("LINKING_API_PORT precisa ser um número.") from error
    if not 1 <= port <= 65535:
        raise ValueError("LINKING_API_PORT precisa estar entre 1 e 65535.")

    return Settings(
        discord_client_id=values["DISCORD_OAUTH_CLIENT_ID"],
        discord_client_secret=values["DISCORD_OAUTH_CLIENT_SECRET"],
        session_secret=session_secret,
        public_url=public_url,
        host=values.get("LINKING_API_HOST", "127.0.0.1"),
        port=port,
    )


def _b64encode(value: bytes) -> str:

    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _b64decode(value: str) -> bytes:

    return base64.urlsafe_b64decode(
        value + "=" * (-len(value) % 4)
    )


def _create_session_cookie(
    settings: Settings,
    discord_id: str,
    username: str,
    expires_at: int
) -> str:

    payload = json.dumps(
        {
            "discord_id": discord_id,
            "username": username[:100],
            "expires_at": expires_at,
        },
        separators=(",", ":"),
    ).encode("utf-8")
    encoded = _b64encode(payload)
    signature = hmac.new(
        settings.session_secret,
        encoded.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{encoded}.{_b64encode(signature)}"


def _read_session_cookie(
    settings: Settings,
    cookie: str | None
) -> dict[str, str] | None:

    if not cookie or "." not in cookie:
        return None
    encoded, signature = cookie.split(".", 1)
    expected = hmac.new(
        settings.session_secret,
        encoded.encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        if not hmac.compare_digest(_b64decode(signature), expected):
            return None
        payload = json.loads(_b64decode(encoded))
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
        return None

    discord_id = payload.get("discord_id") if isinstance(payload, dict) else None
    username = payload.get("username") if isinstance(payload, dict) else None
    expires_at = payload.get("expires_at") if isinstance(payload, dict) else None
    if (
        not isinstance(discord_id, str)
        or not discord_id.isdigit()
        or not isinstance(username, str)
        or not isinstance(expires_at, int)
        or expires_at <= int(time.time())
    ):
        return None
    return {"discord_id": discord_id, "username": username}


def _response_error(
    code: str,
    message: str,
    status: int
) -> web.Response:

    return web.json_response(
        {"error": code, "message": message},
        status=status,
        headers={"Cache-Control": "no-store"},
    )


@web.middleware
async def security_headers(request: web.Request, handler):

    if request.method == "POST":
        origin = request.headers.get("Origin")
        if origin != request.app["settings"].origin:
            return _response_error(
                "invalid_origin",
                "A origem da solicitação não foi autorizada.",
                403,
            )

    response = await handler(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' https://fonts.googleapis.com; "
        "font-src https://fonts.gstatic.com; "
        "img-src 'self' data: https://*.rbxcdn.com; "
        "connect-src 'self'; "
        "base-uri 'none'; "
        "form-action 'self'; "
        "frame-ancestors 'none'"
    )
    return response


def _get_authenticated_user(request: web.Request) -> dict[str, str] | None:

    return _read_session_cookie(
        request.app["settings"],
        request.cookies.get(SESSION_COOKIE),
    )


async def _json_body(request: web.Request) -> dict | None:

    if request.content_type != "application/json":
        return None
    try:
        data = await request.json()
    except (json.JSONDecodeError, ValueError):
        return None
    return data if isinstance(data, dict) else None


async def _get_me(request: web.Request) -> web.Response:

    user = _get_authenticated_user(request)
    if user is None:
        return web.json_response(
            {"authenticated": False},
            headers={"Cache-Control": "no-store"},
        )

    try:
        accounts = await ler_contas_vinculadas()
    except (OSError, ValueError) as error:
        print(f"[Link API] Não consegui ler os vínculos: {error}")
        return _response_error(
            "storage_unavailable",
            "Não foi possível consultar os vínculos no momento.",
            503,
        )

    linked = accounts.get(user["discord_id"])
    return web.json_response(
        {
            "authenticated": True,
            "discord": {
                "id": user["discord_id"],
                "username": user["username"],
            },
            "linked": (
                {
                    "roblox_id": linked["roblox_id"],
                    "roblox_username": linked["roblox_username"],
                    "linked_at": linked["linked_at"],
                }
                if isinstance(linked, dict)
                else None
            ),
        },
        headers={"Cache-Control": "no-store"},
    )


async def _start_discord_login(request: web.Request) -> web.Response:

    settings = request.app["settings"]
    state = secrets.token_urlsafe(32)
    request.app["oauth_states"][state] = time.time() + OAUTH_STATE_TTL_SECONDS
    for existing_state, expiry in tuple(request.app["oauth_states"].items()):
        if expiry <= time.time():
            request.app["oauth_states"].pop(existing_state, None)

    authorize_url = DISCORD_AUTHORIZE_URL + "?" + urlencode(
        {
            "client_id": settings.discord_client_id,
            "redirect_uri": settings.redirect_uri,
            "response_type": "code",
            "scope": "identify",
            "state": state,
        }
    )
    response = web.HTTPSeeOther(authorize_url)
    response.set_cookie(
        OAUTH_STATE_COOKIE,
        state,
        max_age=OAUTH_STATE_TTL_SECONDS,
        httponly=True,
        secure=settings.secure_cookies,
        samesite="Lax",
        path="/api/auth",
    )
    raise response


async def _discord_oauth_callback(request: web.Request) -> web.Response:

    settings = request.app["settings"]
    state = request.query.get("state", "")
    cookie_state = request.cookies.get(OAUTH_STATE_COOKIE, "")
    expiry = request.app["oauth_states"].pop(state, 0)
    if (
        not state
        or not cookie_state
        or not hmac.compare_digest(state, cookie_state)
        or expiry <= time.time()
        or request.query.get("error")
    ):
        response = web.HTTPSeeOther("/?auth=failed")
        response.del_cookie(
            OAUTH_STATE_COOKIE,
            path="/api/auth",
            secure=settings.secure_cookies,
            httponly=True,
            samesite="Lax",
        )
        raise response

    code = request.query.get("code")
    if not code:
        raise web.HTTPBadRequest(text="O Discord não retornou o código OAuth.")

    timeout = aiohttp.ClientTimeout(total=15)
    try:
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(
                DISCORD_TOKEN_URL,
                data={
                    "client_id": settings.discord_client_id,
                    "client_secret": settings.discord_client_secret,
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": settings.redirect_uri,
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            ) as response:
                token_data = await response.json(content_type=None)
                if response.status != 200:
                    raise ValueError("Discord OAuth token exchange failed.")

            if not isinstance(token_data, dict):
                raise ValueError("Discord OAuth returned an invalid response.")
            access_token = token_data.get("access_token")
            if not isinstance(access_token, str) or not access_token:
                raise ValueError("Discord OAuth did not return an access token.")

            async with session.get(
                DISCORD_CURRENT_USER_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            ) as response:
                user_data = await response.json(content_type=None)
                if response.status != 200:
                    raise ValueError("Discord identity lookup failed.")
            if not isinstance(user_data, dict):
                raise ValueError("Discord identity lookup returned invalid data.")
    except (
        aiohttp.ClientError,
        asyncio.TimeoutError,
        ValueError,
        json.JSONDecodeError,
    ) as error:
        print(f"[Link API] Falha no login OAuth do Discord: {error}")
        raise web.HTTPSeeOther("/?auth=failed") from error

    discord_id = user_data.get("id")
    username = user_data.get("global_name") or user_data.get("username")
    if (
        not isinstance(discord_id, str)
        or not discord_id.isdigit()
        or not isinstance(username, str)
    ):
        raise web.HTTPSeeOther("/?auth=failed")

    expires_at = int(time.time()) + SESSION_TTL_SECONDS
    session_value = _create_session_cookie(
        settings,
        discord_id,
        username,
        expires_at,
    )
    response = web.HTTPSeeOther("/")
    response.set_cookie(
        SESSION_COOKIE,
        session_value,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        secure=settings.secure_cookies,
        samesite="Lax",
        path="/",
    )
    response.del_cookie(
        OAUTH_STATE_COOKIE,
        path="/api/auth",
        secure=settings.secure_cookies,
        httponly=True,
        samesite="Lax",
    )
    raise response


async def _require_user(request: web.Request) -> dict[str, str] | web.Response:

    user = _get_authenticated_user(request)
    if user is None:
        return _response_error(
            "authentication_required",
            "Entre com sua conta Discord para continuar.",
            401,
        )
    return user


async def _start_link(request: web.Request) -> web.Response:

    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    body = await _json_body(request)
    username = body.get("username") if body else None
    if not isinstance(username, str):
        return _response_error(
            "invalid_username",
            "Informe seu username Roblox.",
            400,
        )
    username = username.strip()
    if not ROBLOX_USERNAME_PATTERN.fullmatch(username):
        return _response_error(
            "invalid_username",
            "Use de 3 a 20 caracteres: letras, números ou sublinhado.",
            400,
        )

    discord_id = user["discord_id"]
    try:
        accounts = await ler_contas_vinculadas()
    except (OSError, ValueError) as error:
        print(f"[Link API] Não consegui consultar os vínculos: {error}")
        return _response_error(
            "storage_unavailable",
            "Não foi possível consultar os vínculos no momento.",
            503,
        )
    if discord_id in accounts:
        return _response_error(
            "discord_already_linked",
            "Sua conta Discord já tem uma conta Roblox vinculada.",
            409,
        )

    now = time.time()
    last_started = request.app["last_start"].get(discord_id, 0)
    if now - last_started < LINK_START_COOLDOWN_SECONDS:
        return _response_error(
            "rate_limited",
            "Aguarde alguns segundos antes de tentar novamente.",
            429,
        )
    request.app["last_start"][discord_id] = now

    try:
        roblox_id, canonical_username = await buscar_usuario_roblox(username)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
        print(f"[Link API] Não consegui consultar o username Roblox: {error}")
        return _response_error(
            "roblox_lookup_failed",
            "Não encontrei esse username ou o Roblox está indisponível.",
            422,
        )

    if any(
        isinstance(account, dict)
        and account.get("roblox_id") == roblox_id
        for account in accounts.values()
    ):
        return _response_error(
            "roblox_already_linked",
            "Essa conta Roblox já está vinculada a outra conta Discord.",
            409,
        )

    expires_at = int(now + LINK_ATTEMPT_TTL_SECONDS)
    code = f"SD-{secrets.token_hex(4).upper()}"
    attempt = LinkAttempt(
        discord_id=discord_id,
        roblox_id=roblox_id,
        roblox_username=canonical_username,
        code=code,
        expires_at=expires_at,
    )
    request.app["attempts"][discord_id] = attempt

    return web.json_response(
        {
            "roblox_id": roblox_id,
            "roblox_username": canonical_username,
            "profile_url": (
                f"https://www.roblox.com/users/{roblox_id}/profile"
            ),
            "code": code,
            "expires_at": expires_at,
        },
        status=201,
        headers={"Cache-Control": "no-store"},
    )


async def _get_pending_link(request: web.Request) -> web.Response:

    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user

    attempt = request.app["attempts"].get(user["discord_id"])
    if attempt is None:
        return web.json_response({"pending": None})
    if attempt.expires_at <= time.time():
        request.app["attempts"].pop(user["discord_id"], None)
        return web.json_response({"pending": None})

    return web.json_response(
        {
            "pending": {
                "roblox_id": attempt.roblox_id,
                "roblox_username": attempt.roblox_username,
                "profile_url": (
                    f"https://www.roblox.com/users/"
                    f"{attempt.roblox_id}/profile"
                ),
                "code": attempt.code,
                "expires_at": attempt.expires_at,
            }
        },
        headers={"Cache-Control": "no-store"},
    )


async def _verify_link(request: web.Request) -> web.Response:

    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user

    discord_id = user["discord_id"]
    lock = request.app["verify_locks"].setdefault(
        discord_id,
        asyncio.Lock(),
    )
    async with lock:
        attempt = request.app["attempts"].get(discord_id)
        if attempt is None:
            return _response_error(
                "attempt_expired",
                "Não há uma vinculação pendente. Inicie novamente.",
                410,
            )
        if attempt.expires_at <= time.time():
            request.app["attempts"].pop(discord_id, None)
            return _response_error(
                "attempt_expired",
                "O código expirou. Inicie a vinculação novamente.",
                410,
            )

        try:
            bio = await buscar_bio_roblox(attempt.roblox_id)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
            print(f"[Link API] Não consegui verificar a bio Roblox: {error}")
            return _response_error(
                "bio_lookup_failed",
                "Não foi possível consultar a bio agora. Tente novamente.",
                502,
            )
        if not bio_contem_codigo(bio, attempt.code):
            return _response_error(
                "code_not_found",
                "Ainda não encontrei o código na bio pública desse perfil.",
                409,
            )

        try:
            await buscar_perfil_sniper_duels(attempt.roblox_id)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
            print(f"[Link API] Não consegui verificar o perfil Sniper Duels: {error}")
            return _response_error(
                "sniper_profile_unavailable",
                "Não consegui confirmar o perfil no Sniper Duels. "
                "Confira se o perfil existe e tente novamente.",
                502,
            )

        if attempt.expires_at <= time.time():
            request.app["attempts"].pop(discord_id, None)
            return _response_error(
                "attempt_expired",
                "O código expirou durante a verificação. Inicie novamente.",
                410,
            )

        try:
            result = await salvar_vinculo(
                int(discord_id),
                attempt.roblox_id,
                attempt.roblox_username,
            )
        except (OSError, ValueError) as error:
            print(f"[Link API] Não consegui salvar o vínculo: {error}")
            return _response_error(
                "storage_unavailable",
                "A verificação passou, mas não consegui salvar o vínculo.",
                503,
            )

        if result == "discord_already_linked":
            request.app["attempts"].pop(discord_id, None)
            return _response_error(
                "discord_already_linked",
                "Sua conta Discord já tem uma conta Roblox vinculada.",
                409,
            )
        if result == "roblox_already_linked":
            request.app["attempts"].pop(discord_id, None)
            return _response_error(
                "roblox_already_linked",
                "Essa conta Roblox já está vinculada a outra conta Discord.",
                409,
            )
        if result != "linked":
            print(f"[Link API] Estado inesperado ao salvar vínculo: {result!r}")
            return _response_error(
                "link_failed",
                "Não consegui concluir o vínculo. Tente novamente.",
                500,
            )

        request.app["attempts"].pop(discord_id, None)
        request.app["last_start"].pop(discord_id, None)
        return web.json_response(
            {
                "linked": True,
                "roblox_id": attempt.roblox_id,
                "roblox_username": attempt.roblox_username,
                "linked_at": time.strftime(
                    "%Y-%m-%dT%H:%M:%SZ",
                    time.gmtime(),
                ),
            },
            headers={"Cache-Control": "no-store"},
        )


async def _cancel_link(request: web.Request) -> web.Response:

    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    request.app["attempts"].pop(user["discord_id"], None)
    return web.json_response({"cancelled": True})


async def _logout(request: web.Request) -> web.Response:

    user = _get_authenticated_user(request)
    if user is not None:
        request.app["attempts"].pop(user["discord_id"], None)
    response = web.json_response({"logged_out": True})
    response.del_cookie(
        SESSION_COOKIE,
        path="/",
        secure=request.app["settings"].secure_cookies,
        httponly=True,
        samesite="Lax",
    )
    return response


async def _serve_index(request: web.Request) -> web.FileResponse:

    return web.FileResponse(request.app["site_root"] / "index.html")


def create_app(
    settings: Settings,
    site_root: Path | None = None
) -> web.Application:

    root = site_root or Path(__file__).resolve().parents[1]
    app = web.Application(
        middlewares=[security_headers],
        client_max_size=MAX_REQUEST_SIZE,
    )
    app["settings"] = settings
    app["site_root"] = root
    app["oauth_states"] = {}
    app["attempts"] = {}
    app["verify_locks"] = {}
    app["last_start"] = {}
    app.add_routes(
        [
            web.get("/", _serve_index),
            web.get("/styles.css", lambda request: web.FileResponse(root / "styles.css")),
            web.get("/app.js", lambda request: web.FileResponse(root / "app.js")),
            web.get("/api/health", lambda _: web.json_response({"ok": True})),
            web.get("/api/me", _get_me),
            web.get("/api/link/pending", _get_pending_link),
            web.get("/api/auth/discord", _start_discord_login),
            web.get("/api/auth/callback", _discord_oauth_callback),
            web.post("/api/auth/logout", _logout),
            web.post("/api/link/start", _start_link),
            web.post("/api/link/verify", _verify_link),
            web.post("/api/link/cancel", _cancel_link),
        ]
    )
    return app


async def start_linking_api() -> web.AppRunner | None:

    settings = load_settings()
    if settings is None:
        return None

    runner = web.AppRunner(create_app(settings), access_log=None)
    await runner.setup()
    try:
        site = web.TCPSite(runner, settings.host, settings.port)
        await site.start()
    except OSError:
        await runner.cleanup()
        raise

    print(
        f"[Link API] Escutando em {settings.host}:{settings.port}; "
        "publique externamente somente atrás de HTTPS."
    )
    return runner
