const usernameForm = document.querySelector("#username-form");
const usernameInput = document.querySelector("#roblox-username");
const errorMessage = document.querySelector("#form-error");
const verificationPanel = document.querySelector("#verification-panel");
const backendPanel = document.querySelector("#backend-panel");
const indicators = [...document.querySelectorAll("[data-step-indicator]")];
const toast = document.querySelector("#toast");
let toastTimeout;

function showStep(step) {
  usernameForm.hidden = step !== 1;
  verificationPanel.hidden = step !== 2;
  backendPanel.hidden = step !== 3;

  indicators.forEach((indicator) => {
    const active = Number(indicator.dataset.stepIndicator) === step;
    const complete = Number(indicator.dataset.stepIndicator) < step;
    indicator.classList.toggle("active", active);
    indicator.classList.toggle("complete", complete);
  });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toast.classList.remove("visible");
  }, 2400);
}

usernameForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const username = usernameInput.value.trim();

  if (username.length < 3 || username.length > 20) {
    errorMessage.textContent = "O username precisa ter entre 3 e 20 caracteres.";
    usernameInput.focus();
    return;
  }

  errorMessage.textContent = "";
  const profileLink = document.querySelector("#roblox-profile-link");
  profileLink.href = `https://www.roblox.com/search/users?keyword=${encodeURIComponent(username)}`;
  showStep(2);
});

document.querySelector("#back-to-username").addEventListener("click", () => {
  showStep(1);
  usernameInput.focus();
});

document.querySelector("#back-to-verification").addEventListener("click", () => {
  showStep(2);
});

document.querySelector("#copy-code").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText("DEMO-1234");
    button.textContent = "Copiado";
    window.setTimeout(() => {
      button.textContent = "Copiar";
    }, 1400);
  } catch {
    showToast("Não foi possível copiar. Selecione o código manualmente.");
  }
});

document.querySelector("#simulate-continue").addEventListener("click", () => {
  showStep(3);
});
