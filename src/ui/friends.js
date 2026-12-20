// Friends UI: modal panel showing your QR code + copyable invite link,
// display-name editing, and the live friend list (working status, progress
// per scale, per-task breakdown, statistics). Friends are added by opening
// an invite link (shared as a message link or scanned from the QR code).
// Friends data comes only from the io friends service via app.friends.

import { app } from "./context.js";
import { escapeHtml } from "../core/tasks.js";
import { formatDurationInput } from "../core/duration.js";
import {
  buildFriendInviteUrl,
  buildFriendQrPayload,
  formatFriendCode,
  normalizeFriendCode,
  describeFriendStatus,
  sanitizeDisplayName,
  MAX_DISPLAY_NAME_LENGTH,
} from "../core/friends.js";
import { renderQrSvg } from "../core/qr.js";
import { showModal, closeModal } from "./modal.js";
import { openLogin, openSignup } from "./auth-modals.js";

let panelUnsub = null;
let panelModalOpen = false;
let nameDraft = null;
let addMessage = "";
let addError = false;
let copyMessage = "";
let nameMessage = "";
let nameError = false;
let pendingFriendCode = null;

function currentWindow() {
  return typeof window !== "undefined" ? window : null;
}

export function getFriendParamFromUrl(win = currentWindow()) {
  const loc = win?.location;
  if (!loc) return "";
  try {
    const url = new URL(loc.href || "https://time-manager.test/");
    const value = url.searchParams.get("friend");
    if (value) return value;
  } catch {}
  try {
    const search = typeof loc.search === "string" ? loc.search : "";
    const value = new URLSearchParams(search).get("friend");
    return value || "";
  } catch {
    return "";
  }
}

export function readFriendCodeFromUrl(win = currentWindow()) {
  return normalizeFriendCode(getFriendParamFromUrl(win));
}

/** Remove the ?friend= parameter from the address bar without reloading. */
export function clearFriendParamFromUrl(win = currentWindow()) {
  const loc = win?.location;
  if (!loc) return false;
  let url;
  try {
    url = new URL(loc.href || "https://time-manager.test/");
  } catch {
    return false;
  }
  if (!url.searchParams.has("friend")) return false;
  url.searchParams.delete("friend");
  const next = url.pathname + url.search + url.hash;
  try {
    if (win.history && typeof win.history.replaceState === "function") {
      win.history.replaceState({}, "", next);
      return true;
    }
    if (typeof loc.replace === "function") {
      loc.replace(next);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function friendsService() {
  return app.friends || null;
}

function appBaseUrl() {
  const loc = currentWindow()?.location;
  if (!loc) return "https://time-manager.test/";
  const origin = loc.origin || "https://time-manager.test";
  const pathname = loc.pathname || "/";
  return `${origin}${pathname}`;
}

export function buildInviteLinkFor(profile) {
  const code = profile?.friendCode;
  if (!code) return "";
  try {
    return buildFriendInviteUrl(code, appBaseUrl());
  } catch {
    return "";
  }
}

function handleFriendsModalClosed() {
  if (!panelModalOpen) return;
  panelModalOpen = false;
  if (panelUnsub) {
    try { panelUnsub(); } catch {}
    panelUnsub = null;
  }
  addMessage = "";
  addError = false;
  copyMessage = "";
  nameMessage = "";
  nameError = false;
  nameDraft = null;
  try { friendsService()?.setPanelOpen(false); } catch {}
}

function repaint() {
  const state = friendsService()?.getState() || null;
  const panel = document.getElementById("friends-panel");
  if (!panel) return;
  panel.innerHTML = renderContent(state);
  wirePanel(state);
}

function renderSignedOut() {
  const pending = pendingFriendCode
    ? `<p class="friends-pending">Sign in to add friend <strong>${escapeHtml(formatFriendCode(pendingFriendCode))}</strong>.</p>`
    : "";
  return `
    <div class="friends-signed-out">
      <p class="friends-intro">Friends need an account so progress can sync between devices. Sign in or create one to share your invite link and see each other's progress.</p>
      ${pending}
      <div class="friends-auth-actions">
        <button type="button" class="btn btn-primary" id="friends-login-btn">Log in</button>
        <button type="button" class="btn" id="friends-signup-btn">Save progress</button>
      </div>
    </div>`;
}

function renderFriendCard(friend, now) {
  const pub = friend.public;
  const uid = escapeHtml(friend.uid);
  const status = describeFriendStatus(pub, now);
  const displayName = pub ? escapeHtml(pub.displayName) : "Friend";
  const initial = escapeHtml((pub?.displayName || "F").trim().charAt(0).toUpperCase() || "F");
  const statusLabel = escapeHtml(status.label);
  const updated = status.updatedLabel ? `<div class="friend-updated">${escapeHtml(status.updatedLabel)}</div>` : "";
  const errorHtml = friend.error
    ? `<div class="friends-error friend-card-error">${escapeHtml(friend.error)}</div>`
    : "";
  if (!pub) {
    return `
      <div class="friend-card ${status.working ? "working" : ""}" data-friend-uid="${uid}">
        <div class="friend-card-head">
          <div class="friend-identity">
            <span class="friend-avatar">${initial}</span>
            <div>
              <div class="friend-name">${displayName}</div>
              <div class="friend-status"><span class="status-dot"></span>${statusLabel}</div>
            </div>
          </div>
          <button type="button" class="btn btn-sm friend-remove-btn" data-action="remove-friend" data-friend-uid="${uid}">Remove</button>
        </div>
        ${errorHtml || `<p class="friend-share-note">No progress shared yet.</p>`}
      </div>`;
  }

  const scales = Object.values(pub.scales || {}).sort((a, b) => Number(a.duration) - Number(b.duration) || a.name.localeCompare(b.name));
  const scalesHtml = scales.length
    ? scales.map((scale) => {
        const percent = Math.max(0, Math.min(100, Number(scale.percent) || 0));
        return `
          <div class="friend-scale" data-scale-id="${escapeHtml(scale.id)}">
            <div class="friend-scale-head">
              <span class="friend-scale-name">${escapeHtml(scale.name)}${scale.streak > 0 ? ` <span class="friend-streak" title="Current streak">${escapeHtml(String(scale.streak))} streak</span>` : ""}</span>
              <span class="friend-scale-value">${escapeHtml(formatDurationInput(scale.elapsed))} / ${escapeHtml(formatDurationInput(scale.goal))} · ${escapeHtml(String(Math.round(percent)))}%</span>
            </div>
            <div class="friend-progress"><span class="friend-progress-fill" style="width:${percent}%"></span></div>
          </div>`;
      }).join("")
    : `<p class="friend-share-note">No time scales shared yet.</p>`;

  const tasks = Object.values(pub.tasks || {}).sort((a, b) => a.name.localeCompare(b.name));
  const tasksHtml = tasks.length
    ? `<div class="friend-tasks">
        <div class="friend-section-title">Tasks</div>
        ${tasks.map((task) => {
          const taskScales = Object.values(task.scales || {});
          const best = taskScales.reduce((top, scale) => (scale.percent > (top?.percent ?? -1) ? scale : top), null);
          const pct = best ? Math.round(Number(best.percent) || 0) : 0;
          const running = task.running || (pub.currentTask && task.name === pub.currentTask.name);
          return `
            <div class="friend-task ${running ? "running" : ""} ${best?.done ? "done" : ""}" data-task-name="${escapeHtml(task.name)}">
              <span class="friend-task-name">${best?.done ? "✓ " : ""}${escapeHtml(task.name)}</span>
              <span class="friend-task-value">${taskScales.length ? `${escapeHtml(String(pct))}%` : "—"}${task.running ? " · working" : ""}</span>
            </div>`;
        }).join("")}
      </div>`
    : "";

  const stats = pub.statistics || {};
  const statsHtml = `
    <div class="friend-stats">
      <span class="friend-stat"><strong>${escapeHtml(formatDurationInput(stats.totalWork || 0))}</strong> total work</span>
      <span class="friend-stat"><strong>${escapeHtml(String(stats.finishedTasks || 0))}</strong> finished tasks</span>
      <span class="friend-stat"><strong>${escapeHtml(String(stats.finishedCycles || 0))}</strong> cycles</span>
      <span class="friend-stat"><strong>${escapeHtml(String(stats.bestStreak || 0))}</strong> best streak</span>
    </div>`;

  return `
    <div class="friend-card ${status.working ? "working" : ""}" data-friend-uid="${uid}">
      <div class="friend-card-head">
        <div class="friend-identity">
          <span class="friend-avatar">${initial}</span>
          <div>
            <div class="friend-name">${displayName}</div>
            <div class="friend-status ${status.working ? "working" : ""}"><span class="status-dot"></span>${statusLabel}</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm friend-remove-btn" data-action="remove-friend" data-friend-uid="${uid}">Remove</button>
      </div>
      ${updated}
      ${errorHtml}
      ${statsHtml}
      ${scalesHtml}
      ${tasksHtml}
    </div>`;
}

function renderContent(state) {
  if (!state || !state.uid || state.status === "signed-out") return renderSignedOut();
  if (state.status === "loading") {
    return `<div class="friends-loading">Loading friends…</div>`;
  }
  if (state.status === "error") {
    return `
      <div class="friends-error">${escapeHtml(state.error || "Could not load friends.")}</div>
      <button type="button" class="btn" id="friends-retry-btn">Try again</button>`;
  }

  const profile = state.profile || { friendCode: "", displayName: "Friend" };
  const code = profile.friendCode;
  const inviteUrl = buildInviteLinkFor(profile);
  let qrHtml = "";
  try {
    const payload = buildFriendQrPayload(code, appBaseUrl());
    qrHtml = renderQrSvg(payload, { title: "Friend QR code", border: 4 });
  } catch (error) {
    qrHtml = `<div class="friends-error">QR code unavailable: ${escapeHtml(error?.message || "payload too long")}</div>`;
  }
  nameDraft = nameDraft === null ? profile.displayName : nameDraft;

  const friends = state.friends || [];
  const now = Date.now();
  const friendsHtml = friends.length
    ? friends.map((friend) => renderFriendCard(friend, now)).join("")
    : `<p class="friends-empty">No friends yet. Share your link or QR code, or open a friend's link to connect.</p>`;

  const listError = state.listError
    ? `<div class="friends-error">${escapeHtml(state.listError)}</div>`
    : "";

  return `
    <div class="friends-own">
      <div class="friends-qr" id="friends-qr" aria-label="Your friend QR code">${qrHtml}</div>
      <p class="friend-share-note">Friends can scan this QR code or open your link to add you.</p>
      <div class="friends-link-row">
        <label class="friends-label" for="friends-invite-link">Your invite link</label>
        <div class="friends-link-controls">
          <input type="text" id="friends-invite-link" class="friends-link-input" readonly value="${escapeHtml(inviteUrl)}" aria-label="Your friend invite link">
          <button type="button" class="btn btn-primary btn-sm" id="friends-copy-link">Copy link</button>
        </div>
        ${copyMessage ? `<div class="friends-copy-status" id="friends-copy-status">${escapeHtml(copyMessage)}</div>` : `<div class="friends-copy-status" id="friends-copy-status"></div>`}
      </div>
      <div class="friends-name-row">
        <label class="friends-label" for="friends-display-name-input">Display name</label>
        <div class="friends-name-controls">
          <input type="text" id="friends-display-name-input" maxlength="${MAX_DISPLAY_NAME_LENGTH}" value="${escapeHtml(nameDraft)}" aria-label="Display name">
          <button type="button" class="btn btn-sm" id="friends-save-name">Save name</button>
        </div>
        ${nameMessage ? `<div class="friends-name-status ${nameError ? "friends-error" : ""}" id="friends-name-status">${escapeHtml(nameMessage)}</div>` : `<div class="friends-name-status" id="friends-name-status"></div>`}
      </div>
    </div>

    ${addMessage ? `<div class="friends-add-status ${addError ? "friends-error" : ""}" id="friends-add-status">${escapeHtml(addMessage)}</div>` : `<div class="friends-add-status" id="friends-add-status"></div>`}

    <div class="friends-list">
      <div class="friends-section-title">Friends (${friends.length})</div>
      ${listError}
      ${friendsHtml}
    </div>`;
}

function wirePanel(state) {
  const service = friendsService();
  const panel = document.getElementById("friends-panel");
  if (!panel) return;

  if (!state || !state.uid || state.status === "signed-out") {
    panel.querySelector("#friends-login-btn")?.addEventListener("click", () => {
      closeModal("modal");
      openLogin();
    });
    panel.querySelector("#friends-signup-btn")?.addEventListener("click", () => {
      closeModal("modal");
      openSignup();
    });
    return;
  }
  if (state.status === "error") {
    panel.querySelector("#friends-retry-btn")?.addEventListener("click", async () => {
      const user = app.auth?.currentUser?.() || null;
      if (user) await service.activate(user);
      repaint();
    });
    return;
  }
  if (state.status !== "ready") return;

  const profile = state.profile || {};
  const inviteUrl = buildInviteLinkFor(profile);

  panel.querySelector("#friends-copy-link")?.addEventListener("click", async () => {
    const ok = await copyText(inviteUrl);
    copyMessage = ok ? "Link copied! Send it to a friend." : "Clipboard unavailable — select the link above and copy it.";
    repaint();
  });

  const nameInput = panel.querySelector("#friends-display-name-input");
  nameInput?.addEventListener("input", () => {
    if (nameInput) nameDraft = nameInput.value;
  });
  panel.querySelector("#friends-save-name")?.addEventListener("click", async () => {
    const value = nameInput ? nameInput.value : nameDraft;
    const clean = sanitizeDisplayName(value, "");
    if (!clean) {
      nameMessage = "Enter a display name up to 32 characters.";
      nameError = true;
      repaint();
      return;
    }
    nameMessage = "Saving…";
    nameError = false;
    repaint();
    const result = await service.updateDisplayName(clean);
    if (result?.ok) {
      nameMessage = "Name updated.";
      nameError = false;
      nameDraft = null;
    } else {
      nameMessage = result?.message || "Could not update your name.";
      nameError = true;
    }
    repaint();
  });

  for (const button of panel.querySelectorAll(".friend-remove-btn")) {
    button.addEventListener("click", async () => {
      const friendUid = button.getAttribute("data-friend-uid") || "";
      if (!friendUid) return;
      const card = button.closest(".friend-card");
      const name = card?.querySelector(".friend-name")?.textContent || "this friend";
      const confirmed = typeof confirm === "function"
        ? confirm(`Remove ${name} from your friends? They'll be removed from both sides.`)
        : true;
      if (!confirmed) return;
      const result = await service.removeFriend(friendUid);
      if (!result?.ok) {
        addMessage = result?.message || "Could not remove friend.";
        addError = true;
        repaint();
      }
    });
  }
}

async function copyText(text) {
  const value = String(text ?? "");
  if (!value) return false;
  try {
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : null;
    if (clip && typeof clip.writeText === "function") {
      await clip.writeText(value);
      return true;
    }
  } catch {}
  try {
    const input = document.getElementById("friends-invite-link");
    if (input && typeof document.execCommand === "function") {
      input.focus?.();
      input.select?.();
      if (document.execCommand("copy")) return true;
    }
  } catch {}
  return false;
}

export function openFriends(options = {}) {
  const service = friendsService();
  const { message = "", isError = false } = options || {};
  panelModalOpen = true;
  addMessage = message;
  addError = isError;
  copyMessage = "";
  nameMessage = "";
  nameError = false;
  nameDraft = null;
  if (panelUnsub) {
    try { panelUnsub(); } catch {}
    panelUnsub = null;
  }
  if (service) {
    panelUnsub = service.subscribe(() => repaint());
    try { service.setPanelOpen(true); } catch {}
  }
  showModal({
    title: "Friends",
    bodyHtml: `<div id="friends-panel" class="friends-panel"></div>`,
    submitLabel: "Close",
    onSubmit: () => closeModal("modal"),
    onClose: handleFriendsModalClosed,
  });
  const cancel = document.getElementById("modal-cancel");
  if (cancel) cancel.style.display = "none";
  repaint();
}

/** The playful modal shown when someone opens their own friend link. */
export function openSelfFriendModal() {
  showModal({
    title: "That's your own code!",
    bodyHtml: `
      <div class="friends-self-modal">
        <p style="margin-top: 0;">Nice try — you just tried to add <strong>yourself</strong>. 🪞</p>
        <p>That's like mailing a letter to your own mailbox: very efficient, but it won't make you any new friends.</p>
        <p style="margin-bottom: 0;">Copy your invite link from the Friends panel and send it to someone else instead. Your future study buddy will thank you.</p>
      </div>`,
    submitLabel: "Fair enough",
    onSubmit: () => closeModal("modal"),
  });
  const cancel = document.getElementById("modal-cancel");
  if (cancel) cancel.style.display = "none";
}

/**
 * Handle a `?friend=CODE` link. Signed out: open the friends sign-in prompt
 * and remember the code. Signed in: own code opens a funny modal; another
 * code adds the friend and opens the friends panel. Always strips the URL
 * parameter afterwards.
 */
export async function handleFriendLink() {
  const rawParam = getFriendParamFromUrl();
  const urlCode = normalizeFriendCode(rawParam);
  const code = urlCode || pendingFriendCode;
  if (!rawParam && !pendingFriendCode) return { handled: false };
  // Consume the URL parameter right away so a concurrent session callback
  // cannot handle the same link twice.
  if (rawParam) clearFriendParamFromUrl();
  const service = friendsService();
  const user = app.auth?.currentUser?.() || null;

  if (!user) {
    pendingFriendCode = code;
    openFriends();
    return { handled: false, pending: true, code };
  }

  pendingFriendCode = null;
  const ownCode = (service?.getState?.() || {}).profile?.friendCode || "";
  if (code && ownCode && code === ownCode) {
    openSelfFriendModal();
    return { handled: true, self: true };
  }

  let result = null;
  if (!code) {
    addMessage = "That friend link doesn't contain a valid friend code.";
    addError = true;
  } else {
    result = await service?.addFriend?.(code);
    if (result?.ok) {
      const name = result.friend?.public?.displayName || formatFriendCode(code);
      addMessage = `Added ${name} to your friends.`;
      addError = false;
    } else {
      addMessage = result?.message || "Could not add that friend.";
      addError = true;
    }
  }
  openFriends({ message: addMessage, isError: addError });
  return { handled: true, self: false, result };
}

/** Test helper: forget any remembered pending friend code. */
export function resetPendingFriendCode() {
  pendingFriendCode = null;
}
