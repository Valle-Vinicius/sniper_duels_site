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
const checkingPanel = document.querySelector("#checking-panel");
const successPanel = document.querySelector("#success-panel");
const indicators = [...document.querySelectorAll("[data-step-indicator]")];
const toast = document.querySelector("#toast");
const toastMessage = document.querySelector("#toast-message");
const profilePreview = document.querySelector("#profile-preview");
const character = document.querySelector("#character");
const characterImage = document.querySelector("#character-img");
const characterSilhouette = document.querySelector("#character-silhouette");
const trustList = document.querySelector(".trust-list");
const fieldStatus = document.querySelector("#field-status");
const discordStatus = document.querySelector("#discord-status");
const submitButton = usernameForm.querySelector(".primary-button");
const continueButton = document.querySelector("#continue-to-registration");
const backToVerificationButton = document.querySelector("#back-to-verification");
const verifyButton = document.querySelector("#verify-registration");
const copyButton = document.querySelector("#copy-code");
const retryButton = document.querySelector("#retry-initialize");
const verificationError = document.querySelector("#verification-error");
const registrationError = document.querySelector("#registration-error");
const soundToggle = document.querySelector("#sound-toggle");
const demoBanner = document.querySelector("#demo-banner");
const aimCursor = document.querySelector("#aim-cursor");
const shotEffect = document.querySelector("#shot-effect");
const entryScope = document.querySelector("#entry-scope");
const buttonContents = new WeakMap();
const demoMode = new URLSearchParams(location.search).get("demo") === "1";
let toastTimeout;
let linkAttempt = null;
let initializationInProgress = false;
let soundEnabled = true;
let audioContext = null;
let characterRequestId = 0;
let shotTimeout;
let foundUsername = null;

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
    title: "Seu cadastro.<br><span>Último passo.</span>",
    copy: "Crie seu perfil no Sniper Duels e volte para confirmar suas contas."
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
  checkingPanel.hidden = step !== "checking";
  successPanel.hidden = step !== 4;
  const indicatorStep = step === "checking" ? 3 : step;

  indicators.forEach((indicator) => {
    const stepNumber = Number(indicator.dataset.stepIndicator);
    const active = indicatorStep < 4 && stepNumber === indicatorStep;
    const complete = stepNumber < indicatorStep;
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

  if (step === "checking") {
    document.querySelector("#intro-kicker").textContent = introContent[3].kicker;
    document.querySelector("#intro-title").innerHTML = introContent[3].title;
    document.querySelector("#intro-copy").textContent = introContent[3].copy;
    if (foundUsername) setGreeting(foundUsername);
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
  if (foundUsername && step >= 2 && step <= 4) {
    setGreeting(foundUsername);
  }
}

function showToast(message, type = "info") {
  toastMessage.textContent = message;
  toast.classList.toggle("toast-success", type === "success");
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toast.classList.remove("visible");
  }, 2600);
}

function primeAudio() {
  if (!soundEnabled || !window.AudioContext) return Promise.resolve(false);
  try {
    audioContext ||= new window.AudioContext();
    if (audioContext.state === "suspended") {
      return audioContext.resume().then(
        () => true,
        (error) => {
          console.warn("Não foi possível ativar o áudio do site.", error);
          return false;
        }
      );
    }
    return Promise.resolve(audioContext.state === "running");
  } catch (error) {
    console.warn("Não foi possível iniciar o áudio do site.", error);
    return Promise.resolve(false);
  }
}

function playSound(kind) {
  if (!soundEnabled || !window.AudioContext) return;
  void primeAudio().then((ready) => {
    if (!ready || !soundEnabled || !audioContext) return;
    try {
      const duration = kind === "shot" ? 0.16 : 0.055;
      const startFrequency = kind === "shot" ? 240 : 820;
      const endFrequency = kind === "shot" ? 48 : 560;
      const startVolume = kind === "shot" ? 0.075 : 0.035;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const now = audioContext.currentTime;

      oscillator.type = kind === "shot" ? "sawtooth" : "sine";
      oscillator.frequency.setValueAtTime(startFrequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
      gain.gain.setValueAtTime(startVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(now);
      oscillator.stop(now + duration);
    } catch (error) {
      console.warn("Não foi possível reproduzir o efeito sonoro.", error);
    }
  });
}

function setGreeting(username) {
  const title = document.querySelector("#intro-title");
  const name = document.createElement("span");
  name.textContent = username;
  title.replaceChildren(document.createTextNode("E aí, "), name);
}

function resetCharacter(hide = true) {
  characterRequestId += 1;
  character.hidden = hide;
  characterImage.hidden = true;
  characterImage.removeAttribute("src");
  characterSilhouette.hidden = false;
  trustList.hidden = false;
}

async function showCharacter(id, cardAvatar = null, cardFallback = null) {
  const robloxId = String(id);
  if (!/^\d+$/.test(robloxId)) {
    console.warn("Avatar Roblox ignorado: ID inválido.");
    return;
  }

  const requestId = ++characterRequestId;
  character.hidden = false;
  characterImage.hidden = true;
  characterSilhouette.hidden = false;

  try {
    const result = await apiRequest(`/api/avatar?id=${encodeURIComponent(robloxId)}`);
    if (requestId !== characterRequestId) return;
    if (!result.url) {
      console.warn(`A API não retornou avatar para o ID Roblox ${robloxId}.`);
      return;
    }

    const avatarUrl = new URL(result.url);
    if (
      avatarUrl.protocol !== "https:" ||
      !(
        avatarUrl.hostname === "rbxcdn.com" ||
        avatarUrl.hostname.endsWith(".rbxcdn.com")
      )
    ) {
      console.warn("A API retornou uma origem de avatar não permitida.");
      return;
    }

    characterImage.onload = () => {
      if (requestId !== characterRequestId) return;
      characterImage.hidden = false;
      characterSilhouette.hidden = true;
      trustList.hidden = true;
    };
    characterImage.onerror = () => {
      if (requestId !== characterRequestId) return;
      characterImage.hidden = true;
      characterSilhouette.hidden = false;
      trustList.hidden = false;
      console.warn(`Não foi possível carregar o avatar Roblox ${robloxId}.`);
    };
    characterImage.src = avatarUrl.href;
    if (cardAvatar) {
      cardAvatar.onload = () => {
        if (requestId !== characterRequestId) return;
        cardAvatar.hidden = false;
        if (cardFallback) cardFallback.hidden = true;
      };
      cardAvatar.onerror = () => {
        if (requestId !== characterRequestId) return;
        cardAvatar.hidden = true;
        if (cardFallback) cardFallback.hidden = false;
        console.warn(`Não foi possível carregar o avatar Roblox ${robloxId} no cartão.`);
      };
      cardAvatar.src = avatarUrl.href;
    }
  } catch (error) {
    if (requestId === characterRequestId) {
      characterImage.hidden = true;
      characterSilhouette.hidden = false;
      trustList.hidden = false;
    }
    console.warn("Falha ao carregar o personagem Roblox.", error);
  }
}

function celebrateSuccess() {
  document.body.classList.remove("success-shot");
  const bounds = character.getBoundingClientRect();
  shotEffect.style.setProperty("--shot-x", `${bounds.left + bounds.width / 2}px`);
  shotEffect.style.setProperty("--shot-y", `${bounds.top + bounds.height / 2}px`);
  void shotEffect.offsetWidth;
  document.body.classList.add("success-shot");
  window.clearTimeout(shotTimeout);
  shotTimeout = window.setTimeout(() => {
    document.body.classList.remove("success-shot");
  }, 1100);
  playSound("shot");
}

function setButtonLoading(button, label, loading) {
  button.disabled = loading;
  if (loading) {
    if (!buttonContents.has(button)) buttonContents.set(button, button.innerHTML);
    button.innerHTML =
      `${label} <span class="button-scope" aria-hidden="true"></span>`;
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
    sniper_profile_unavailable: "Não encontrei seu cadastro no Sniper Duels. Use o link de cadastro acima, volte aqui e confirme novamente.",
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
  avatar.className = "preview-avatar avatar-fallback";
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

function renderOperatorCard(account) {
  const card = document.querySelector("#success-profile");
  const header = document.createElement("div");
  header.className = "operator-card-head";

  const brand = document.createElement("span");
  brand.className = "operator-card-brand";
  brand.textContent = "SNIPER DUELS · OPERADOR";

  const verified = document.createElement("span");
  verified.className = "verified-badge";
  verified.innerHTML = '<span aria-hidden="true">✓</span> Verificado';
  header.append(brand, verified);

  const body = document.createElement("div");
  body.className = "operator-card-body";
  const avatar = document.createElement("div");
  avatar.className = "operator-card-avatar";
  const fallback = document.createElement("span");
  fallback.className = "operator-avatar-fallback";
  fallback.textContent = account.roblox_username.slice(0, 1).toUpperCase();
  const image = document.createElement("img");
  image.alt = `Avatar Roblox de ${account.roblox_username}`;
  image.hidden = true;
  avatar.append(fallback, image);

  const details = document.createElement("div");
  details.className = "operator-card-info";
  const label = document.createElement("span");
  label.className = "operator-card-label";
  label.textContent = "IDENTIDADE ROBLOX";
  const username = document.createElement("strong");
  username.className = "operator-card-name";
  username.textContent = account.roblox_username;
  const identifier = document.createElement("span");
  identifier.className = "operator-card-id";
  identifier.textContent = `@${account.roblox_username} · ID ${account.roblox_id}`;
  details.append(label, username, identifier);
  body.append(avatar, details);

  const footer = document.createElement("div");
  footer.className = "operator-card-foot";
  const status = document.createElement("span");
  status.textContent = "VÍNCULO CONFIRMADO";
  const date = document.createElement("time");
  date.id = "linked-date";
  date.textContent = account.linked_at
    ? new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(account.linked_at))
    : "Agora";
  footer.append(status, date);
  card.replaceChildren(header, body, footer);
  return { image, fallback };
}

function showLinkedAccount(account, alreadyLinked = false) {
  foundUsername = account.roblox_username;
  setGreeting(account.roblox_username);
  const cardAvatar = renderOperatorCard(account);
  void showCharacter(account.roblox_id, cardAvatar.image, cardAvatar.fallback);
  document.querySelector("#success-panel h3").textContent = alreadyLinked
    ? "Sua conta já está vinculada"
    : "Conta vinculada com sucesso";
  document.querySelector("#success-panel .panel-copy").textContent =
    alreadyLinked
      ? "Este é o vínculo Roblox atualmente associado ao seu Discord."
      : "Vínculo concluído. Você pode fechar esta guia e voltar ao Discord.";
  document.querySelector("#finish-button").innerHTML =
    'Fechar esta guia <span aria-hidden="true">×</span>';
  discordStatus.innerHTML = demoMode
    ? "<span></span> Demonstração"
    : "<span></span> Discord conectado";
  if (!alreadyLinked) celebrateSuccess();
  showStep(4);
  showToast(
    alreadyLinked
      ? `${account.roblox_username} já vinculado`
      : `${account.roblox_username} vinculado`,
    "success"
  );
}

function renderRobloxPreview(attempt) {
  foundUsername = attempt.roblox_username;
  setGreeting(attempt.roblox_username);
  void showCharacter(attempt.roblox_id);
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
  if (demoMode) {
    demoBanner.hidden = false;
    discordStatus.innerHTML = "<span></span> Demonstração";
    showStep(1);
    usernameInput.value = "DemoUser";
    usernameInput.focus();
    initializationInProgress = false;
    return;
  }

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
  if (demoMode) {
    linkAttempt = {
      code: "SD-DEMO-123",
      roblox_id: "1",
      roblox_username: username,
      profile_url: "https://www.roblox.com/users/1/profile"
    };
    document.querySelector("#verification-code").textContent = linkAttempt.code;
    document.querySelector("#roblox-profile-link").href = linkAttempt.profile_url;
    document.querySelector("#verification-panel .panel-copy").textContent =
      "Demonstração: este código é fictício e não precisa ser colocado na bio.";
    renderRobloxPreview(linkAttempt);
    showStep(2);
    return;
  }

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
  foundUsername = null;
  document.querySelector("#verification-code").textContent = "—";
  profilePreview.hidden = true;
  fieldStatus.textContent = "";
  resetCharacter();
  showStep(1);
  usernameInput.focus();
});

copyButton.addEventListener("click", async () => {
  if (!linkAttempt?.code) return;
  primeAudio();
  try {
    await navigator.clipboard.writeText(linkAttempt.code);
    copyButton.textContent = "Copiado";
    playSound("click");
    showToast("Código copiado", "success");
    window.setTimeout(() => {
      copyButton.textContent = "Copiar";
    }, 1400);
  } catch {
    showToast("Não foi possível copiar. Selecione o código manualmente.");
  }
});

continueButton.addEventListener("click", () => {
  verificationError.textContent = "";
  registrationError.textContent = "";
  showStep(3);
});

backToVerificationButton.addEventListener("click", () => {
  registrationError.textContent = "";
  showStep(2);
});

verifyButton.addEventListener("click", async () => {
  registrationError.textContent = "";
  verificationError.textContent = "";
  setButtonLoading(verifyButton, "Consultando", true);
  showStep("checking");
  primeAudio();
  try {
    if (demoMode) {
      await new Promise((resolve) => window.setTimeout(resolve, 650));
      showLinkedAccount({
        roblox_id: linkAttempt.roblox_id,
        roblox_username: linkAttempt.roblox_username,
        linked_at: new Date().toISOString()
      });
      linkAttempt = null;
      return;
    }

    const result = await apiRequest("/api/link/verify", { method: "POST" });
    showLinkedAccount({
      roblox_id: result.roblox_id,
      roblox_username: result.roblox_username,
      linked_at: result.linked_at
    });
    linkAttempt = null;
  } catch (error) {
    if (["code_not_found", "attempt_expired", "bio_lookup_failed"]
      .includes(error.message)) {
      showStep(2);
      verificationError.textContent = friendlyError(error);
    } else {
      showStep(3);
      registrationError.textContent = friendlyError(error);
    }
    if (error.message === "attempt_expired") {
      linkAttempt = null;
      document.querySelector("#verification-code").textContent = "Expirado";
    }
  } finally {
    setButtonLoading(verifyButton, "Já fiz meu cadastro — confirmar", false);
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

soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundToggle.textContent = soundEnabled ? "Som: ligado" : "Som: desligado";
  soundToggle.setAttribute("aria-pressed", String(soundEnabled));
  soundToggle.setAttribute(
    "aria-label",
    soundEnabled ? "Silenciar sons" : "Ativar sons"
  );
});

if (!window.AudioContext) soundToggle.hidden = true;

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest(".primary-button, .copy-button") || !event.clientX) return;

  const hitmarker = document.createElement("span");
  hitmarker.className = "hitmarker";
  hitmarker.setAttribute("aria-hidden", "true");
  hitmarker.style.left = `${event.clientX}px`;
  hitmarker.style.top = `${event.clientY}px`;
  document.body.append(hitmarker);
  window.setTimeout(() => hitmarker.remove(), 250);
});

function playEntryScope() {
  const storageKey = "sniper-duels-entry-scope-seen";
  try {
    if (sessionStorage.getItem(storageKey)) {
      entryScope.remove();
      return;
    }
    sessionStorage.setItem(storageKey, "1");
  } catch (error) {
    console.warn("Não foi possível guardar o estado da animação de entrada.", error);
  }

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    entryScope.remove();
    return;
  }

  entryScope.classList.add("playing");
  entryScope.addEventListener("animationend", () => entryScope.remove(), { once: true });
  window.setTimeout(() => entryScope.remove(), 850);
}

if (window.matchMedia("(min-width: 801px) and (pointer: fine)").matches) {
  document.addEventListener("pointermove", (event) => {
    aimCursor.style.left = `${event.clientX}px`;
    aimCursor.style.top = `${event.clientY}px`;
  });
} else {
  aimCursor.hidden = true;
}

document.querySelector("#finish-button").addEventListener("click", () => {
  window.close();
  showToast("Vínculo concluído. Pode fechar esta guia e voltar ao Discord.");
});

playEntryScope();
initialize();
