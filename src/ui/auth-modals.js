// Sign up / Log in modals. The two flows are deliberately separate:
// sign up creates the account (main.js migrates local data on success);
// log in only authenticates and never migrates or creates accounts.

import { app } from "./context.js";
import { authErrorMessage } from "../io/auth.js";
import { escapeHtml } from "../core/tasks.js";
import { showModal, closeModal } from "./modal.js";

function authFormBody(intro, email = "", { showTerms = false } = {}) {
  const termsHtml = showTerms ? `
    <div class="form-group">
      <label style="display: flex; gap: 8px; align-items: flex-start; font-weight: normal;">
        <input type="checkbox" id="terms-checkbox" style="margin-top: 3px;">
        <span>
          J'accepte les
          <a href="./legal.html" target="_blank" rel="noopener">conditions d'utilisation</a>
          et la
          <a href="./legal.html" target="_blank" rel="noopener">politique de confidentialité</a>.
          <span style="color:red">*</span>
        </span>
      </label>
    </div>` : "";
  return `
    ${intro ? `<p style="margin-top: 0; font-size: 0.95em;">${intro}</p>` : ""}
    <div class="form-group">
      <label for="email-input">Email <span style="color:red">*</span></label>
      <input type="email" id="email-input" autocomplete="email" value="${escapeHtml(email)}">
    </div>
    <div class="form-group">
      <label for="password-input">Password <span style="color:red">*</span></label>
      <input type="password" id="password-input" autocomplete="current-password">
    </div>
    ${termsHtml}
    <p id="auth-error" style="color: red; display: none; margin-top: 10px;"></p>`;
}

function showAuthError(message, suggestion = null) {
  const error = document.getElementById("auth-error");
  if (!error) return;
  error.textContent = message;
  error.style.display = "block";
  if (suggestion) {
    const button = document.createElement("button");
    button.type = "button";
    button.id = "auth-switch-btn";
    button.className = "btn btn-secondary btn-sm";
    button.style.marginTop = "8px";
    button.textContent = suggestion.label;
    button.addEventListener("click", suggestion.onClick);
    error.appendChild(document.createElement("br"));
    error.appendChild(button);
  }
}

export function openSignup(email = "") {
  showModal({
    title: "Sign up",
    bodyHtml: authFormBody("Create an account to save your progress. Your local data will be moved to your new account.", email, { showTerms: true }),
    submitLabel: "Sign up",
    onSubmit: async () => {
      // Legal acceptance: account creation requires explicit agreement to the
      // terms + privacy policy (GDPR art. 7 / French consumer law). Log in
      // never asks again — pre-existing accounts accepted at sign-up time.
      if (!document.getElementById("terms-checkbox")?.checked) {
        showAuthError("Please accept the terms of use and privacy policy to create an account.");
        return;
      }
      const emailValue = document.getElementById("email-input")?.value || "";
      const password = document.getElementById("password-input")?.value || "";
      try {
        await app.auth.signUp(emailValue, password);
        closeModal("modal");
      } catch (error) {
        console.error("Sign up failed:", error);
        const suggestion = error?.code === "auth/email-already-in-use"
          ? { label: "Log in instead", onClick: () => openLogin(emailValue) }
          : null;
        showAuthError(`${authErrorMessage(error)} Your local data is still here on this device.`, suggestion);
      }
    },
  });
}

export function openLogin(email = "") {
  showModal({
    title: "Log in",
    bodyHtml: authFormBody("", email),
    submitLabel: "Log in",
    onSubmit: async () => {
      const emailValue = document.getElementById("email-input")?.value || "";
      const password = document.getElementById("password-input")?.value || "";
      try {
        await app.auth.logIn(emailValue, password);
        closeModal("modal");
      } catch (error) {
        console.error("Log in failed:", error);
        const suggestion = error?.code === "auth/user-not-found" || error?.code === "auth/invalid-credential"
          ? { label: "Sign up instead", onClick: () => openSignup(emailValue) }
          : null;
        showAuthError(authErrorMessage(error), suggestion);
      }
    },
  });
}
