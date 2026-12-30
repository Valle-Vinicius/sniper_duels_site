const usernameForm = document.querySelector("#username-form");
const usernameInput = document.querySelector("#roblox-username");
const errorMessage = document.querySelector("#form-error");
const loginPanel = document.querySelector("#login-panel");
const loginError = document.querySelector("#login-error");
const loadingPanel = document.querySelector("#loading-panel");
const offlinePanel = document.querySelector("#offline-panel");
const offlineMessage = document.querySelector("#offline-message");
const verificationPanel = document.querySelector("#verification-panel");
const backendPanel = document.querySelector("#backend-panel");
const successPanel = document.querySelector("#success-panel");
const indicators = [...document.querySelectorAll("[data-step-indicator]")];
const toast = document.querySelector("#toast");
const profilePreview = document.querySelector("#profile-preview");
const fieldStatus = document.querySelector("#field-status");
const discordStatus = document.querySelector("#discord-status");
const submitButton = usernameForm.querySelector(".primary-button");
const verifyButton = document.querySelector("#simulate-continue");
const copyButton = document.querySelector("#copy-code");
const retryButton = document.querySelector("#retry-initialize");
const verificationError = document.querySelector("#verification-error");
const buttonContents = new WeakMap();
let toastTimeout;
let linkAttempt = null;
let initializationInProgress = false;

const introContent = {
  1: {
    kicker: "CONTA E SEGURANÇA",
    title: "Seu perfil.<br><span>Seu progresso.</span>",
    copy: "Vincule seu Roblox para acessar os recursos do Sniper Duels pelo Discord."
  },
  2: {
    kicker: "PROVA DE PROPRIEDADE",
    title: "Confirme.<br><span>Em poucos passos.</span>",
    copy: "Publique o código temporário no seu perfil. Não pedimos senha ou dados privados."
  },
  3: {
    kicker: "VERIFICAÇÃO SEGURA",
    title: "Só mais um<br><span>instante.</span>",
    copy: "Estamos confirmando o código e o perfil no Sniper Duels."
  },
  4: {
    kicker: "VINCULAÇÃO CONCLUÍDA",
    title: "Identidade confirmada.<br><span>Bem-vindo.</span>",
    copy: "Sua conta Roblox está pronta para aparecer nos recursos do Sniper Duels."
  }
};

function showStep(step) {
  loginPanel.hidden = step !== 0;
  loadingPanel.hidden = step !== "loading";
  offlinePanel.hidden = step !== "offline";
  usernameForm.hidden = step !== 1;
  verificationPanel.hidden = step !== 2;
  backendPanel.hidden = step !== 3;
  successPanel.hidden = step !== 4;

  indicators.forEach((indicator) => {
    const indicatorStep = Number(indicator.dataset.stepIndicator);
    const active = step < 4 && indicatorStep === step;
    const complete = indicatorStep < step;
    indicator.classList.toggle("active", active);
    indicator.classList.toggle("complete", complete);
  });

  if (step === "loading") {
    document.querySelector("#intro-kicker").textContent = "VALIDANDO LINK";
    document.querySelector("#intro-title").innerHTML =
      "Carregando.<br><span>Aguarde um instante.</span>";
    document.querySelector("#intro-copy").textContent =
      "Estamos validando seu link e preparando o processo de vinculação.";
    return;
  }

  if (step === "offline") {
    document.querySelector("#intro-kicker").textContent = "SERVIÇO INDISPONÍVEL";
    document.querySelector("#intro-title").innerHTML =
      "Bot offline.<br><span>Tente novamente.</span>";
    document.querySelector("#intro-copy").textContent =
      "Não foi possível conectar ao serviço de vinculação.";
    return;
  }

  if (step === 0) {
    document.querySelector("#intro-kicker").textContent = "CONTA E SEGURANÇA";
    document.querySelector("#intro-title").innerHTML =
      "Link inválido.<br><span>Peça outro no Discord.</span>";
    document.querySelector("#intro-copy").textContent =
      "Use o link privado enviado pelo comando /vincular. Links expiram e só podem ser usados uma vez.";
    return;
  }

  const intro = introContent[step];
  document.querySelector("#intro-kicker").textContent = intro.kicker;
  document.querySelector("#intro-title").innerHTML = intro.title;
  document.querySelector("#intro-copy").textContent = intro.copy;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toast.classList.remove("visible");
  }, 2600);
}

function setButtonLoading(button, label, loading) {
  button.disabled = loading;
  if (loading) {
    if (!buttonContents.has(button)) buttonContents.set(button, button.innerHTML);
    button.innerHTML =
      `${label} <span class="button-spinner" aria-hidden="true"></span>`;
  } else if (buttonContents.has(button)) {
    button.innerHTML = buttonContents.get(button);
    buttonContents.delete(button);
  }
}

async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch {
    throw new Error("backend_unavailable");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "request_failed");
    error.status = response.status;
    error.messageForUser = data.message;
    throw error;
  }
  return data;
}

function friendlyError(error) {
  const messages = {
    authentication_required: "Entre com sua conta Discord para continuar.",
    invalid_link: "Esse link não é válido. Gere outro usando /vincular no Discord.",
    link_expired: "Esse link expirou ou já foi usado. Gere outro usando /vincular.",
    invalid_username: "Confira o username Roblox e tente novamente.",
    roblox_lookup_failed: "Não encontrei esse username ou o Roblox está indisponível.",
    discord_already_linked: "Sua conta Discord já tem uma conta Roblox vinculada.",
    roblox_already_linked: "Essa conta Roblox já está vinculada a outro Discord.",
    rate_limited: "Aguarde alguns segundos antes de tentar novamente.",
    code_not_found: "Ainda não encontrei o código na bio pública. Confira se salvou a bio e tente de novo.",
    attempt_expired: "O código expirou. Inicie a vinculação novamente.",
    bio_lookup_failed: "Não foi possível consultar a bio agora. Tente novamente.",
    sniper_profile_unavailable: "Não consegui confirmar o perfil no Sniper Duels. Confira se ele existe e tente novamente.",
    storage_unavailable: "O serviço de vínculos está indisponível no momento.",
    backend_unavailable: "Não consegui conectar ao serviço de vinculação.",
    invalid_origin: "A origem desta página não está autorizada pelo backend."
  };
  return messages[error.message] || error.messageForUser ||
    "Ocorreu um erro. Tente novamente em instantes.";
}

function renderProfile(container, username, robloxId) {
  container.replaceChildren();

  const avatar = document.createElement("span");
  avatar.className = "success-avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = username.slice(0, 1).toUpperCase();

  const details = document.createElement("div");
  details.className = "preview-copy";
  const displayName = document.createElement("strong");
  displayName.textContent = username;
  const identifier = document.createElement("span");
  identifier.textContent = `@${username} · ID ${robloxId}`;
  details.append(displayName, identifier);
  container.append(avatar, details);
}

function showLinkedAccount(account, alreadyLinked = false) {
  renderProfile(
    document.querySelector("#success-profile"),
    account.roblox_username,
    account.roblox_id
  );
  document.querySelector("#linked-date").textContent = account.linked_at
    ? new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(account.linked_at))
    : "Agora";
  document.querySelector("#success-panel h3").textContent = alreadyLinked
    ? "Sua conta já está vinculada"
    : "Conta vinculada com sucesso";
  document.querySelector("#success-panel .panel-copy").textContent =
    alreadyLinked
      ? "Este é o vínculo Roblox atualmente associado ao seu Discord."
      : "Vínculo concluído. Você pode fechar esta guia e voltar ao Discord.";
  document.querySelector("#finish-button").innerHTML =
    'Fechar esta guia <span aria-hidden="true">×</span>';
  discordStatus.innerHTML = "<span></span> Discord conectado";
  showStep(4);
}

function renderRobloxPreview(attempt) {
  fieldStatus.className = "field-status valid";
  fieldStatus.textContent = "✓";
  profilePreview.hidden = false;
  profilePreview.className = "profile-preview found";
  renderProfile(
    profilePreview,
    attempt.roblox_username,
    attempt.roblox_id
  );
  const badge = document.createElement("span");
  badge.className = "found-badge";
  badge.textContent = "Encontrada";
  profilePreview.append(badge);
}

function showOffline(error) {
  showStep("offline");
  offlineMessage.textContent = error && error.message !== "backend_unavailable"
    ? `${friendlyError(error)} Você pode tentar novamente.`
    : "Não consegui conectar ao bot. Verifique se ele está online e tente novamente.";
}

async function initialize() {
  if (initializationInProgress) return;
  initializationInProgress = true;
  showStep("loading");
  loginError.textContent = "";
  offlineMessage.textContent =
    "Não consegui conectar ao bot. Verifique se ele está online e tente novamente.";
  const ticket = new URLSearchParams(location.hash.slice(1)).get("ticket");

  try {
    if (ticket) {
      history.replaceState(null, "", location.pathname);
      try {
        await apiRequest("/api/auth/session", {
          method: "POST",
          body: { ticket }
        });
      } catch (error) {
        if (["invalid_link", "link_expired", "authentication_required"]
          .includes(error.message)) {
          showStep(0);
          loginError.textContent = friendlyError(error);
        } else {
          showOffline(error);
        }
        return;
      }
    }

    const session = await apiRequest("/api/me");
    if (!session.authenticated) {
      showStep(0);
      loginError.textContent = ticket
        ? "Não consegui validar este link. Gere outro usando /vincular no Discord."
        : "Abra o link privado enviado pelo comando /vincular no Discord.";
      return;
    }

    discordStatus.innerHTML = "<span></span> Discord confirmado";
    if (session.linked) {
      showLinkedAccount(session.linked, true);
    } else {
      const pendingResponse = await apiRequest("/api/link/pending");
      if (pendingResponse.pending) {
        linkAttempt = pendingResponse.pending;
        usernameInput.value = linkAttempt.roblox_username;
        document.querySelector("#verification-code").textContent =
          linkAttempt.code;
        document.querySelector("#roblox-profile-link").href =
          linkAttempt.profile_url;
        renderRobloxPreview(linkAttempt);
        showStep(2);
      } else {
        showStep(1);
        usernameInput.focus();
      }
    }
  } catch (error) {
    showOffline(error);
  } finally {
    initializationInProgress = false;
  }
}

usernameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = usernameInput.value.trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    errorMessage.textContent = "Use entre 3 e 20 caracteres: letras, números ou _.";
    usernameInput.focus();
    return;
  }

  errorMessage.textContent = "";
  setButtonLoading(submitButton, "Localizando perfil", true);
  try {
    linkAttempt = await apiRequest("/api/link/start", {
      method: "POST",
      body: { username }
    });
    document.querySelector("#verification-code").textContent = linkAttempt.code;
    document.querySelector("#roblox-profile-link").href = linkAttempt.profile_url;
    document.querySelector("#verification-panel .panel-copy").textContent =
      `Adicione o código à bio pública de @${linkAttempt.roblox_username}. O código expira em 15 minutos.`;
    renderRobloxPreview(linkAttempt);
    showStep(2);
  } catch (error) {
    errorMessage.textContent = friendlyError(error);
    if (error.status === 401) showStep(0);
  } finally {
    setButtonLoading(submitButton, "Continuar", false);
  }
});

document.querySelector("#back-to-username").addEventListener("click", async () => {
  verificationError.textContent = "";
  try {
    await apiRequest("/api/link/cancel", { method: "POST" });
  } catch (error) {
    showToast(friendlyError(error));
    return;
  }
  linkAttempt = null;
  document.querySelector("#verification-code").textContent = "—";
  profilePreview.hidden = true;
  fieldStatus.textContent = "";
  showStep(1);
  usernameInput.focus();
});

copyButton.addEventListener("click", async () => {
  if (!linkAttempt?.code) return;
  try {
    await navigator.clipboard.writeText(linkAttempt.code);
    copyButton.textContent = "Copiado";
    window.setTimeout(() => {
      copyButton.textContent = "Copiar";
    }, 1400);
  } catch {
    showToast("Não foi possível copiar. Selecione o código manualmente.");
  }
});

verifyButton.addEventListener("click", async () => {
  verificationError.textContent = "";
  setButtonLoading(verifyButton, "Verificando", true);
  showStep(3);
  try {
    const result = await apiRequest("/api/link/verify", { method: "POST" });
    showLinkedAccount({
      roblox_id: result.roblox_id,
      roblox_username: result.roblox_username,
      linked_at: result.linked_at
    });
    linkAttempt = null;
  } catch (error) {
    showStep(2);
    verificationError.textContent = friendlyError(error);
    if (error.status === 410) {
      linkAttempt = null;
      document.querySelector("#verification-code").textContent = "Expirado";
    }
  } finally {
    setButtonLoading(verifyButton, "Já atualizei minha bio", false);
  }
});

retryButton.addEventListener("click", async () => {
  setButtonLoading(retryButton, "Tentando novamente", true);
  try {
    await initialize();
  } finally {
    setButtonLoading(retryButton, "Tentar novamente", false);
  }
});

document.querySelector("#finish-button").addEventListener("click", () => {
  window.close();
  showToast("Vínculo concluído. Pode fechar esta guia e voltar ao Discord.");
});

initialize();
