// Header auth state + give-up lockout overlay (ported from v1).
// Signed out: "Save progress" + "Log in" (login hidden only
// while signed in — it stays in the DOM). Signed in: a profile icon button
// that opens a small menu with the account email and "Log out".

import { app, statisticsMap } from "./context.js";
import { getGiveUpEvents, formatGiveUpCountdown } from "../core/stats.js";
import { closeModal } from "./modal.js";

export const GIVE_UP_LOCKOUT_MS = 7 * 24 * 60 * 60 * 1000;

const HEADER_ACTION_SELECTOR = ".header-icon-btn";
const HEADER_HOVER_HALO_PX = 20;

let giveUpLockoutInterval = null;
let expandedHeaderAction = null;
let hoverBoundHeaderActions = null;

function setExpandedHeaderAction(button) {
  if (expandedHeaderAction === button) return;
  expandedHeaderAction?.classList?.remove("is-expanded");
  expandedHeaderAction = button || null;
  expandedHeaderAction?.classList?.add("is-expanded");
}

function isInsideHeaderActions(node, headerActions) {
  if (!node) return false;
  if (typeof headerActions.contains === "function") return headerActions.contains(node);
  for (let current = node; current; current = current.parentNode) {
    if (current === headerActions) return true;
  }
  return false;
}

function headerActionFromTarget(target, headerActions) {
  const button = target?.closest?.(HEADER_ACTION_SELECTOR);
  return button && isInsideHeaderActions(button, headerActions) ? button : null;
}

function pointerNearHeaderActions(event, headerActions) {
  const rect = headerActions.getBoundingClientRect?.();
  if (!rect || (!rect.width && !rect.height)) return false;
  const x = Number(event?.clientX);
  const y = Number(event?.clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return x >= rect.left - HEADER_HOVER_HALO_PX
    && x <= rect.right + HEADER_HOVER_HALO_PX
    && y >= rect.top - HEADER_HOVER_HALO_PX
    && y <= rect.bottom + HEADER_HOVER_HALO_PX;
}

// Keep the most recently hovered header action expanded while the pointer is
// on or near the action cluster. Leaving that region clears the sticky class,
// and hovering a different action moves it there.
function bindHeaderActionHover(headerActions) {
  if (hoverBoundHeaderActions === headerActions) return;
  hoverBoundHeaderActions = headerActions;

  const isTouch = (event) => event?.pointerType === "touch";

  headerActions.addEventListener("pointerover", (event) => {
    if (isTouch(event)) return;
    const button = headerActionFromTarget(event.target, headerActions);
    if (button) setExpandedHeaderAction(button);
  });

  document.addEventListener("pointermove", (event) => {
    if (isTouch(event)) return;
    const button = headerActionFromTarget(event.target, headerActions);
    if (button) {
      setExpandedHeaderAction(button);
      return;
    }
    if (!expandedHeaderAction) return;
    if (isInsideHeaderActions(event.target, headerActions)) return;
    if (!pointerNearHeaderActions(event, headerActions)) setExpandedHeaderAction(null);
  });

  const clearExpandedAction = () => setExpandedHeaderAction(null);
  document.documentElement?.addEventListener?.("pointerleave", clearExpandedAction);
  document.documentElement?.addEventListener?.("mouseleave", clearExpandedAction);
  if (typeof window !== "undefined") window.addEventListener?.("blur", clearExpandedAction);
}

export function renderHeader() {
  const user = app.auth?.currentUser?.() || null;
  const headerActions = document.querySelector("header > div:last-child") || document.querySelector("header div");
  if (!headerActions) return;

  bindHeaderActionHover(headerActions);
  setExpandedHeaderAction(null);

  // Remove any previous auth controls, then rebuild. Static buttons
  // (toggle-details, give-up, help, reset) are wired by index.html/main.js;
  // here we only manage the auth controls.
  document.getElementById("btn-signup")?.remove();
  document.getElementById("profile-menu-wrap")?.remove();
  document.getElementById("btn-logout")?.remove();
  document.getElementById("signed-in-email")?.remove();
  const loginButton = document.getElementById("btn-open-login");

  if (user) {
    if (loginButton) loginButton.style.display = "none";

    const profileWrap = document.createElement("div");
    profileWrap.id = "profile-menu-wrap";
    profileWrap.className = "profile-menu-wrap";

    const profileButton = document.createElement("button");
    profileButton.type = "button";
    profileButton.id = "btn-profile";
    profileButton.className = "profile-btn";
    profileButton.title = "Account";
    profileButton.setAttribute("aria-label", "Account");
    profileButton.setAttribute("aria-haspopup", "true");
    profileButton.setAttribute("aria-expanded", "false");
    profileButton.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>`;

    const menu = document.createElement("div");
    menu.id = "profile-menu";
    menu.className = "profile-menu";
    menu.setAttribute("role", "menu");

    const label = document.createElement("div");
    label.className = "profile-menu-label";
    label.textContent = "Signed in as";

    const email = document.createElement("span");
    email.id = "signed-in-email";
    email.className = "profile-menu-email";
    email.title = user.email || "";
    email.textContent = user.email || "";

    const logoutButton = document.createElement("button");
    logoutButton.type = "button";
    logoutButton.className = "btn";
    logoutButton.id = "btn-logout";
    logoutButton.title = "Log out of your account.";
    logoutButton.textContent = "Log out";

    const closeMenu = () => {
      menu.classList.remove("open");
      profileButton.setAttribute("aria-expanded", "false");
    };

    profileButton.addEventListener("click", (event) => {
      event?.stopPropagation?.();
      const willOpen = !menu.classList.contains("open");
      if (willOpen) menu.classList.add("open");
      else menu.classList.remove("open");
      profileButton.setAttribute("aria-expanded", String(willOpen));
    });

    menu.addEventListener("click", (event) => event?.stopPropagation?.());

    logoutButton.addEventListener("click", async () => {
      closeMenu();
      try {
        await app.auth.logOut();
      } catch (error) {
        console.error("Log out failed:", error);
      }
    });

    document.addEventListener("click", (event) => {
      if (!menu.classList.contains("open") || !profileWrap.isConnected) return;
      if (profileWrap.contains?.(event.target)) return;
      closeMenu();
    });

    document.addEventListener("keydown", (event) => {
      if (event?.key !== "Escape" || !menu.classList.contains("open") || !profileWrap.isConnected) return;
      closeMenu();
      profileButton.focus?.();
    });

    menu.appendChild(label);
    menu.appendChild(email);
    menu.appendChild(logoutButton);
    profileWrap.appendChild(profileButton);
    profileWrap.appendChild(menu);
    headerActions.appendChild(profileWrap);
  } else {
    if (loginButton) loginButton.style.display = "";
    const signupButton = document.createElement("button");
    signupButton.className = "btn btn-primary header-icon-btn header-text-btn is-always-expanded";
    signupButton.id = "btn-signup";
    signupButton.title = "Create an account to save your progress.";
    signupButton.innerHTML = `<span class="header-btn-label">Save progress</span>`;
    signupButton.addEventListener("click", () => app.actions.openSignup?.());
    headerActions.appendChild(signupButton);
  }
}

export function clearGiveUpLockout() {
  const mainElement = document.querySelector("main");
  const overlay = document.getElementById("give-up-lockout-overlay");
  const giveUpButton = document.getElementById("btn-give-up");
  if (mainElement) mainElement.classList.remove("give-up-locked");
  if (overlay) {
    overlay.classList.remove("visible");
    setTimeout(() => overlay.remove(), 400);
  }
  if (giveUpButton) giveUpButton.disabled = false;
  if (giveUpLockoutInterval) {
    clearInterval(giveUpLockoutInterval);
    giveUpLockoutInterval = null;
  }
}

export function showGiveUpReminder() {
  const giveUpEvents = getGiveUpEvents(statisticsMap());
  if (giveUpEvents.length === 0) {
    clearGiveUpLockout();
    return;
  }

  const latestGiveUp = new Date(giveUpEvents[0].start).getTime();
  const remainingMs = latestGiveUp + GIVE_UP_LOCKOUT_MS - Date.now();

  if (remainingMs <= 0) {
    clearGiveUpLockout();
    return;
  }

  const giveUpButton = document.getElementById("btn-give-up");
  if (giveUpButton) giveUpButton.disabled = true;

  const mainElement = document.querySelector("main");
  if (!mainElement) return;

  let overlay = document.getElementById("give-up-lockout-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "give-up-lockout-overlay";
    overlay.className = "give-up-lockout-overlay";
    document.body.appendChild(overlay);
  }

  const updateLockoutDisplay = () => {
    const currentGiveUpEvents = getGiveUpEvents(statisticsMap());
    if (currentGiveUpEvents.length === 0) {
      clearGiveUpLockout();
      return;
    }

    const latest = new Date(currentGiveUpEvents[0].start).getTime();
    const nextRemainingMs = latest + GIVE_UP_LOCKOUT_MS - Date.now();
    if (nextRemainingMs <= 0) {
      clearGiveUpLockout();
      return;
    }

    app.actions.closeFocusedTask?.(true);
    mainElement.classList.add("give-up-locked");
    overlay.innerHTML = `
      <div class="give-up-lockout-card">
        <div class="give-up-lockout-title">Rest now.</div>
        <div class="give-up-lockout-title">You can start working again in <span id="give-up-lockout-countdown">${formatGiveUpCountdown(nextRemainingMs)}</span></div>
        <div class="give-up-lockout-subtitle">You have given up ${currentGiveUpEvents.length} ${currentGiveUpEvents.length === 1 ? "time" : "times"}.</div>
      </div>`;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => overlay.classList.add("visible"));
    } else {
      overlay.classList.add("visible");
    }
  };

  updateLockoutDisplay();

  if (giveUpLockoutInterval) clearInterval(giveUpLockoutInterval);
  giveUpLockoutInterval = setInterval(() => {
    const currentGiveUpEvents = getGiveUpEvents(statisticsMap());
    if (currentGiveUpEvents.length === 0) {
      clearGiveUpLockout();
      return;
    }
    const latest = new Date(currentGiveUpEvents[0].start).getTime();
    const remaining = latest + GIVE_UP_LOCKOUT_MS - Date.now();
    if (remaining <= 0) {
      clearGiveUpLockout();
      return;
    }
    const countdown = document.getElementById("give-up-lockout-countdown");
    if (countdown) countdown.textContent = formatGiveUpCountdown(remaining);
  }, 1000);
}

export function closeModalSilently() {
  closeModal("modal");
}
