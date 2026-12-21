// Firebase debug panel. Available only when the signed-in account's email
// hash is listed in DEBUG_EMAIL_HASHES (src/debug-config.js). Allowlisted
// accounts get a top-bar Debug button; the panel stays closed until that
// button is pressed. It shows live SDK call/snapshot counts and the most
// recent operations.

import { sha256Hex } from "../core/sha256.js";
import { DEBUG_EMAIL_HASHES } from "../debug-config.js";

let deps = {
  getStats: () => ({ get: 0, set: 0, update: 0, onValue: 0, activeListeners: 0, events: 0, operations: [] }),
  subscribeStats: () => () => {},
  resetStats: () => {},
};
let unsubscribeStats = null;
let panelVisible = false;
let panel = null;
let debugAllowed = false;
let debugButton = null;

const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

export function normalizeEmailForHash(email) {
  return String(email ?? "").trim().toLowerCase();
}

export function hashEmail(email) {
  const normalized = normalizeEmailForHash(email);
  return normalized ? sha256Hex(normalized) : "";
}

export function isDebugEmailAllowed(email, hashes = DEBUG_EMAIL_HASHES) {
  const hash = hashEmail(email);
  if (!hash) return false;
  const allowed = (hashes || []).map((h) => String(h || "").trim().toLowerCase());
  return allowed.includes(hash);
}

function ensurePanel() {
  if (panel && panel.isConnected) return panel;
  panel = document.createElement("div");
  panel.id = "debug-panel";
  panel.style.position = "fixed";
  panel.style.right = "12px";
  panel.style.bottom = "12px";
  panel.style.zIndex = "99990";
  panel.style.width = "320px";
  panel.style.maxWidth = "calc(100vw - 24px)";
  panel.style.maxHeight = "50vh";
  panel.style.overflow = "auto";
  panel.style.padding = "10px 12px";
  panel.style.border = "1px solid #333";
  panel.style.borderRadius = "8px";
  panel.style.background = "rgba(20, 20, 20, 0.92)";
  panel.style.color = "#e8e8e8";
  panel.style.fontSize = "12px";
  panel.style.fontFamily = "monospace";
  panel.style.boxShadow = "0 6px 24px rgba(0, 0, 0, 0.35)";
  document.body.appendChild(panel);
  return panel;
}

function renderStats() {
  if (!panelVisible || !panel) return;
  const stats = deps.getStats() || {};
  const operations = Array.isArray(stats.operations) ? stats.operations : [];
  const rows = operations.slice().reverse().map((entry) => (
    `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(entry.op)} ${escapeHtml(entry.path || "")}</div>`
  )).join("");
  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong>Firebase debug</strong>
      <span style="display:flex;gap:6px;">
        <button type="button" id="debug-reset">Reset</button>
        <button type="button" id="debug-close">Close</button>
      </span>
    </div>
    <div style="line-height:1.5;margin-bottom:6px;">
      <div>get: ${stats.get || 0}</div>
      <div>set: ${stats.set || 0}</div>
      <div>update: ${stats.update || 0}</div>
      <div>onValue: ${stats.onValue || 0} (active ${stats.activeListeners || 0})</div>
      <div>snapshot events: ${stats.events || 0}</div>
    </div>
    <div style="border-top:1px solid #555;padding-top:6px;">
      <div style="margin-bottom:3px;color:#aaa;">Recent operations</div>
      ${rows || '<div style="color:#aaa;">none</div>'}
    </div>`;
  panel.querySelector("#debug-reset")?.addEventListener("click", () => {
    deps.resetStats?.();
    renderStats();
  });
  panel.querySelector("#debug-close")?.addEventListener("click", () => hideDebugPanel());
}

function hideDebugPanel() {
  panelVisible = false;
  if (unsubscribeStats) {
    try { unsubscribeStats(); } catch {}
    unsubscribeStats = null;
  }
  panel?.remove();
  panel = null;
  if (debugButton) {
    debugButton.setAttribute("aria-expanded", "false");
    debugButton.title = "Show Firebase debug stats.";
  }
}

function openDebugPanel() {
  if (!debugAllowed) return false;
  ensurePanel();
  if (!panelVisible) {
    panelVisible = true;
    unsubscribeStats = deps.subscribeStats?.(() => renderStats()) || null;
  }
  if (debugButton) {
    debugButton.setAttribute("aria-expanded", "true");
    debugButton.title = "Hide Firebase debug stats.";
  }
  renderStats();
  return true;
}

function toggleDebugPanel() {
  if (panelVisible) {
    hideDebugPanel();
    return false;
  }
  return openDebugPanel();
}

function removeDebugButton() {
  debugButton?.remove();
  debugButton = null;
}

function ensureDebugButton() {
  if (debugButton && debugButton.isConnected) return debugButton;
  const headerActions = document.querySelector("header > div:last-child") || document.querySelector("header div");
  if (!headerActions) return null;
  const button = document.createElement("button");
  button.type = "button";
  button.id = "btn-debug";
  button.className = "btn";
  button.textContent = "Debug";
  button.title = "Show Firebase debug stats.";
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => toggleDebugPanel());
  headerActions.appendChild(button);
  debugButton = button;
  return debugButton;
}

export function initDebugView(options = {}) {
  deps = { ...deps, ...options };
}

export function syncDebugView(user, hashes = DEBUG_EMAIL_HASHES) {
  if (!isDebugEmailAllowed(user?.email, hashes)) {
    debugAllowed = false;
    hideDebugPanel();
    removeDebugButton();
    return false;
  }
  debugAllowed = true;
  ensureDebugButton();
  if (panelVisible) renderStats();
  return true;
}

export function destroyDebugView() {
  debugAllowed = false;
  hideDebugPanel();
  removeDebugButton();
}
