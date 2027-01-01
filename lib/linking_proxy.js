module.exports = async function handler(request, response) {
  const configuredOrigin = process.env.LINKING_API_ORIGIN;
  if (!configuredOrigin) {
    response.status(503).json({
      error: "backend_unavailable",
      message: "O backend do bot não está configurado no Vercel."
    });
    return;
  }

  let apiOrigin;
  try {
    apiOrigin = new URL(configuredOrigin);
  } catch {
    response.status(500).json({
      error: "invalid_backend_origin",
      message: "LINKING_API_ORIGIN precisa ser uma URL válida."
    });
    return;
  }
  if (
    apiOrigin.protocol !== "https:" ||
    apiOrigin.pathname !== "/" ||
    apiOrigin.username ||
    apiOrigin.password ||
    apiOrigin.search ||
    apiOrigin.hash
  ) {
    response.status(500).json({
      error: "invalid_backend_origin",
      message: "O backend deve usar um endereço HTTPS sem caminho adicional."
    });
    return;
  }

  const requestPath = request.url || "";
  if (!requestPath.startsWith("/api/") || requestPath.startsWith("//")) {
    response.status(400).json({
      error: "invalid_api_path",
      message: "Rota de API inválida."
    });
    return;
  }

  const headers = new Headers();
  for (const headerName of ["accept", "content-type", "cookie", "origin"]) {
    const value = request.headers[headerName];
    if (typeof value === "string") headers.set(headerName, value);
  }
  headers.set("ngrok-skip-browser-warning", "true");

  let body;
  if (!["GET", "HEAD"].includes(request.method)) {
    body = request.body;
    if (body && typeof body === "object" && !Buffer.isBuffer(body)) {
      body = JSON.stringify(body);
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }
    }
  }

  try {
    const upstream = await fetch(new URL(requestPath, apiOrigin), {
      method: request.method,
      headers,
      body,
      redirect: "manual"
    });

    for (const headerName of ["cache-control", "content-type", "location"]) {
      const value = upstream.headers.get(headerName);
      if (value) response.setHeader(headerName, value);
    }
    const cookies = upstream.headers.getSetCookie?.();
    if (cookies?.length) {
      response.setHeader("set-cookie", cookies);
    } else {
      const cookie = upstream.headers.get("set-cookie");
      if (cookie) response.setHeader("set-cookie", cookie);
    }

    response.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error("[Link API proxy] Backend request failed:", error);
    response.status(502).json({
      error: "backend_unavailable",
      message: "Não consegui conectar ao bot. Verifique se ele está online."
    });
  }
};
