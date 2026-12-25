// Friends UI: a dedicated Friends modal showing your QR code + copyable
// invite link and the live friend list (working status, progress per scale,
// per-task breakdown). Friends are added by opening an invite link (shared as
// a message link or scanned from the QR code). The display-name editor lives
// separately in the Settings modal's Profile tab; ui/theme.js mounts it here.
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
import {
  attachProgressHover,
  toggleProgressGroup,
  expandedProgressGroups,
  hoverOnlyProgressGroups,
  friendTaskProgressGroupKey,
} from "../progress-morph.js";
import { showModal, closeModal } from "./modal.js";
import { openLogin, openSignup } from "./auth-modals.js";

let panelUnsub = null;
let panelModalOpen = false;
let nameEditorUnsub = null;
let nameEditorMounted = false;
let nameDraft = null;
let addMessage = "";
let addError = false;
let copyMessage = "";
let nameStatus = "idle";
let nameMessage = "";
let nameSaveTimer = null;
let nameSaveSeq = 0;
let pendingFriendCode = null;

const NAME_SAVE_DELAY = 700;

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

function clearNameSaveTimer() {
  if (nameSaveTimer !== null) {
    clearTimeout(nameSaveTimer);
    nameSaveTimer = null;
  }
}

function resetNameState() {
  clearNameSaveTimer();
  nameSaveSeq += 1;
  nameDraft = null;
  nameStatus = "idle";
  nameMessage = "";
}

export function isFriendsPanelMounted() {
  return panelModalOpen;
}

export function unmountFriendsPanel() {
  if (!panelModalOpen) return;
  panelModalOpen = false;
  if (panelUnsub) {
    try { panelUnsub(); } catch {}
    panelUnsub = null;
  }
  addMessage = "";
  addError = false;
  copyMessage = "";
  try { friendsService()?.setPanelOpen(false); } catch {}
}

export function refreshFriendsPanel() {
  if (panelModalOpen) repaint();
}

export function mountFriendsPanel(options = {}) {
  const service = friendsService();
  const { message = "", isError = false, reset = true } = options || {};
  panelModalOpen = true;
  if (reset) {
    addMessage = message;
    addError = isError;
    copyMessage = "";
  }
  if (panelUnsub) {
    try { panelUnsub(); } catch {}
    panelUnsub = null;
  }
  if (service) {
    panelUnsub = service.subscribe(() => repaint());
    try { service.setPanelOpen(true); } catch {}
  }
  repaint();
}

export function isDisplayNameEditorMounted() {
  return nameEditorMounted;
}

export function unmountDisplayNameEditor() {
  if (!nameEditorMounted) return;
  nameEditorMounted = false;
  if (nameEditorUnsub) {
    try { nameEditorUnsub(); } catch {}
    nameEditorUnsub = null;
  }
  resetNameState();
  const host = document.getElementById("profile-name-panel");
  if (host) host.innerHTML = "";
}

export function refreshDisplayNameEditor() {
  if (nameEditorMounted) repaintNameEditor();
}

export function mountDisplayNameEditor(options = {}) {
  const service = friendsService();
  const { reset = true } = options || {};
  nameEditorMounted = true;
  if (reset) resetNameState();
  if (nameEditorUnsub) {
    try { nameEditorUnsub(); } catch {}
    nameEditorUnsub = null;
  }
  if (service) {
    nameEditorUnsub = service.subscribe(() => repaintNameEditor());
  }
  repaintNameEditor();
}

function renderNameField(state) {
  if (!state || !state.uid || state.status !== "ready") return "";
  const profile = state.profile || {};
  nameDraft = nameDraft === null ? (profile.displayName || "") : nameDraft;
  return `<div class="friends-name-row" id="profile-name-row">
    <label class="friends-label" for="friends-display-name-input">Display name</label>
    <div class="friends-name-controls">
      <input type="text" id="friends-display-name-input" maxlength="${MAX_DISPLAY_NAME_LENGTH}" value="${escapeHtml(nameDraft)}" aria-label="Display name" autocomplete="off">
      <span class="friends-name-status${nameStatus === "error" ? " friends-error" : ""}" id="friends-name-status" role="status" aria-live="polite" aria-label="${escapeHtml(nameStatusLabel())}" data-state="${nameStatus}">${renderNameStatusInner()}</span>
    </div>
  </div>`;
}

function repaintNameEditor() {
  if (!nameEditorMounted) return;
  const state = friendsService()?.getState() || null;
  const host = document.getElementById("profile-name-panel");
  if (!host) return;
  if (!state || !state.uid || state.status !== "ready") {
    resetNameState();
    host.innerHTML = "";
    return;
  }
  // Repainting replaces the input; keep focus/caret in the name field while
  // the user is typing and a live friend update arrives.
  const active = document.activeElement;
  const restoreNameFocus = !!active && active.id === "friends-display-name-input"
    && (typeof host.contains === "function" ? host.contains(active) : true);
  let caretStart = null;
  let caretEnd = null;
  if (restoreNameFocus) {
    try {
      caretStart = active.selectionStart;
      caretEnd = active.selectionEnd;
    } catch {}
  }
  host.innerHTML = renderNameField(state);
  wireNameEditor(state, host);
  if (restoreNameFocus) {
    const input = host.querySelector("#friends-display-name-input");
    if (input) {
      try {
        input.focus();
        if (caretStart !== null && typeof input.setSelectionRange === "function") {
          input.setSelectionRange(caretStart, caretEnd);
        }
      } catch {}
    }
  }
}

function repaint() {
  const state = friendsService()?.getState() || null;
  const panel = document.getElementById("friends-panel");
  if (!panel) return;
  if (!state || !state.uid || state.status !== "ready") clearNameSaveTimer();
  // Repainting replaces the inputs; keep focus/caret in the name field while
  // the user is typing and a live friend update arrives.
  const active = document.activeElement;
  const restoreNameFocus = !!active && active.id === "friends-display-name-input"
    && (typeof panel.contains === "function" ? panel.contains(active) : true);
  let caretStart = null;
  let caretEnd = null;
  if (restoreNameFocus) {
    try {
      caretStart = active.selectionStart;
      caretEnd = active.selectionEnd;
    } catch {}
  }
  panel.innerHTML = renderContent(state);
  wirePanel(state);
  if (restoreNameFocus) {
    const input = panel.querySelector("#friends-display-name-input");
    if (input) {
      try {
        input.focus();
        if (caretStart !== null && typeof input.setSelectionRange === "function") {
          input.setSelectionRange(caretStart, caretEnd);
        }
      } catch {}
    }
  }
}

function renderNameCheck(animated) {
  return `<svg class="friends-name-check${animated ? "" : " friends-name-check-static"}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7"></path></svg>`;
}

function renderNameStatusInner() {
  if (nameStatus === "saved") return renderNameCheck(true);
  if (nameStatus === "saving") {
    return `<span class="friends-name-spinner" aria-hidden="true"></span>`;
  }
  if (nameStatus === "error") {
    return `<svg class="friends-name-cross" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"></path></svg>`;
  }
  // Idle: nothing is happening, so just leave a checkmark beside the input.
  return renderNameCheck(false);
}

function nameStatusLabel() {
  if (nameStatus === "saving") return "Saving display name";
  if (nameStatus === "saved") return "Display name updated";
  if (nameStatus === "error") return nameMessage;
  return "Display name saved";
}

function paintNameStatus() {
  const status = document.getElementById("friends-name-status");
  if (!status) return;
  status.dataset.state = nameStatus;
  status.classList.toggle("friends-error", nameStatus === "error");
  status.setAttribute("aria-label", nameStatusLabel());
  status.innerHTML = renderNameStatusInner();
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
        <button type="button" class="btn btn-secondary" id="friends-signup-btn">Save progress</button>
      </div>
    </div>`;
}

const SCALE_COLORS = [
  "hsl(217, 91%, 55%)",
  "hsl(142, 71%, 42%)",
  "hsl(35, 92%, 50%)",
  "hsl(262, 83%, 58%)",
  "hsl(347, 77%, 50%)",
  "hsl(173, 80%, 38%)",
];

const FLAME_PATH = "M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z";

function scaleColor(index) {
  return SCALE_COLORS[((index % SCALE_COLORS.length) + SCALE_COLORS.length) % SCALE_COLORS.length];
}

function rawPercentOf(value) {
  return Math.max(0, Math.round((Number(value) || 0) * 10) / 10);
}

function percentOf(value) {
  return Math.min(100, rawPercentOf(value));
}

function shortenPercent(value) {
  return `${Math.round(rawPercentOf(value))}%`;
}

function renderScaleRing(percent, color, label) {
  const pct = percentOf(percent);
  return `
    <div class="friend-ring" style="--ring-color:${color}" role="img" aria-label="${escapeHtml(label)}">
      <svg class="friend-ring-svg" viewBox="0 0 36 36" aria-hidden="true">
        <circle class="friend-ring-track" cx="18" cy="18" r="15.9155"></circle>
        <circle class="friend-ring-fill" cx="18" cy="18" r="15.9155" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 18 18)"></circle>
      </svg>
      <span class="friend-ring-value">${escapeHtml(String(Math.round(pct)))}%</span>
    </div>`;
}

function renderStreakBadge(streak, completion = false) {
  const count = Math.max(0, Number(streak) || 0);
  const cls = count > 0 ? "active" : "inactive";
  // Same flame-with-number badge as the main time-scale view, just compact.
  return `<span class="streak-badge friend-streak ${cls}${completion ? " completed" : ""}" title="Current streak: ${count}">
    <svg class="flame-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="${FLAME_PATH}"/></svg>
    <span class="streak-number">${escapeHtml(String(count))}</span>
  </span>`;
}

function renderFriendCard(friend, now) {
  const pub = friend.data;
  const uid = escapeHtml(friend.uid);
  const status = describeFriendStatus(pub, now);
  const displayName = pub ? escapeHtml(pub.displayName) : "Friend";
  const initial = escapeHtml((pub?.displayName || "F").trim().charAt(0).toUpperCase() || "F");
  const statusLabel = escapeHtml(status.label);
  const errorHtml = friend.error
    ? `<div class="friends-error friend-card-error">${escapeHtml(friend.error)}</div>`
    : "";
  if (!pub) {
    return `
      <div class="friend-card ${status.working ? "working" : ""}" data-friend-uid="${uid}">
        <div class="friend-card-head">
          <div class="friend-identity">
            <span class="friend-avatar">${initial}</span>
            <div class="friend-identity-text">
              <div class="friend-name">${displayName}</div>
              <div class="friend-status">${statusLabel}</div>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm friend-remove-btn" data-action="remove-friend" data-friend-uid="${uid}">Remove</button>
        </div>
        ${errorHtml || `<p class="friend-share-note">No progress available yet.</p>`}
      </div>`;
  }

  const scales = Object.values(pub.scales || {}).sort((a, b) => Number(a.duration) - Number(b.duration) || a.name.localeCompare(b.name));
  const scaleMeta = new Map(scales.map((scale, index) => [scale.id, { name: scale.name, color: scaleColor(index) }]));
  let nextColorIndex = scales.length;
  const metaForScale = (scaleId) => {
    if (!scaleMeta.has(scaleId)) {
      scaleMeta.set(scaleId, { name: scaleId, color: scaleColor(nextColorIndex++) });
    }
    return scaleMeta.get(scaleId);
  };

  const scalesHtml = scales.length
    ? `<div class="friend-scales">${scales.map((scale) => {
        const percent = percentOf(scale.percent);
        const color = metaForScale(scale.id).color;
        const days = Number(scale.duration) || 0;
        const period = days > 0 ? `${days} day${days === 1 ? "" : "s"}` : "";
        const complete = percent >= 100;
        return `
          <div class="friend-scale${complete ? " completed" : ""}" data-scale-id="${escapeHtml(scale.id)}">
            ${renderScaleRing(percent, color, `${scale.name} ${Math.round(percent)}%`)}
            <div class="friend-scale-name">${escapeHtml(scale.name)}</div>
            ${period ? `<div class="friend-scale-period">${escapeHtml(period)}</div>` : ""}
            <div class="friend-scale-value">${escapeHtml(formatDurationInput(scale.elapsed))} / ${escapeHtml(formatDurationInput(scale.goal))}</div>
            ${renderStreakBadge(scale.streak, complete)}
          </div>`;
      }).join("")}</div>`
    : `<p class="friend-share-note">No time scales shared yet.</p>`;

  const tasks = Object.values(pub.tasks || {}).sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name));
  const tasksHtml = tasks.length
    ? `<div class="friend-tasks">
        <div class="friend-section-title">Tasks</div>
        <div class="friend-tasks-grid">
        ${tasks.map((task) => {
          const taskScales = Object.entries(task.scales || {});
          const running = task.running || (pub.currentTask && task.name === pub.currentTask.name);
          const progressKey = friendTaskProgressGroupKey(friend.uid, task.id || task.name);
          const groupExpanded = expandedProgressGroups.has(progressKey);
          const hoverOnly = hoverOnlyProgressGroups.has(progressKey);
          const itemExpanded = groupExpanded && !hoverOnly;
          const taskScaleHtml = taskScales.length
            ? `<div class="task-progress-list${hoverOnly ? " hover-expanded" : ""}" data-friend-task-key="${escapeHtml(progressKey)}" role="group" aria-label="${escapeHtml(`${task.name} progress by time scale`)}">${taskScales.map(([scaleId, scale]) => {
                const meta = metaForScale(scaleId);
                const pct = rawPercentOf(scale?.percent);
                const elapsed = Math.max(0, Number(scale?.elapsed) || 0);
                const goal = Math.max(0, Number(scale?.goal) || 0);
                const isHabitScale = task.isHabit && Number(scale?.targetSessions) > 0;
                // A 0s goal has no meaningful progress to draw; keep its grid
                // slot as a blank placeholder instead of showing a 100% ring.
                const zeroGoal = !isHabitScale && goal <= 0;
                let indicatorLabel, labelMiddle, labelRight, expandedDetail;
                if (isHabitScale) {
                  const sessions = Number(scale.sessions) || 0;
                  const targetSessions = Number(scale.targetSessions) || 0;
                  const sessionsLeft = Math.max(0, targetSessions - sessions);
                  indicatorLabel = `${sessions} / ${targetSessions}`;
                  labelMiddle = indicatorLabel;
                  labelRight = `${sessionsLeft} session${sessionsLeft === 1 ? "" : "s"} left`;
                  expandedDetail = `${sessions} / ${targetSessions} sessions · ${formatDurationInput(elapsed)} tracked`;
                } else {
                  indicatorLabel = shortenPercent(pct);
                  labelMiddle = `${pct.toFixed(1)}%`;
                  const remaining = Math.max(0, goal - elapsed);
                  labelRight = `${formatDurationInput(remaining)} left`;
                  expandedDetail = `${formatDurationInput(elapsed)} / ${formatDurationInput(goal)}`;
                }
                const circleProgress = Math.max(0, Math.min(100, pct));
                const title = `${meta.name}: ${indicatorLabel}${scale?.done ? " done" : ""}`;
                return `
                  <button type="button" class="task-progress-row${itemExpanded ? " expanded" : ""}${zeroGoal ? " zero-goal" : ""}"
                    data-scale-id="${escapeHtml(scaleId)}" data-friend-task-id="${escapeHtml(task.id || task.name)}"
                    aria-expanded="${groupExpanded}" title="${escapeHtml(title)}">
                    <span class="task-progress-expanded-content">
                      <span class="task-progress-title">${escapeHtml(meta.name)}</span>
                      <span class="progress-bar task-progress-bar" data-progress="${circleProgress / 100}" data-indicator-percent="${pct}" data-indicator-label="${escapeHtml(indicatorLabel)}" style="--progress-color:${meta.color};">
                        <span class="progress-bar-fill" style="width: ${circleProgress}%; background: ${meta.color};"></span>
                        <svg class="progress-morph-shape" aria-hidden="true" focusable="false" preserveAspectRatio="none">
                          <path class="progress-morph-track" fill-rule="evenodd"></path>
                          <path class="progress-morph-fill" fill-rule="evenodd"></path>
                        </svg>
                        <span class="progress-indicator-value" aria-hidden="${groupExpanded}">${escapeHtml(indicatorLabel)}</span>
                        <span class="task-progress-summary">
                          <span class="task-progress-percent">${escapeHtml(labelMiddle)}</span>
                          <span class="task-progress-remaining">${escapeHtml(labelRight)}</span>
                        </span>
                      </span>
                      <span class="task-progress-details" aria-hidden="${!groupExpanded}">${escapeHtml(expandedDetail)}</span>
                    </span>
                  </button>`;
              }).join("")}</div>`
            : "";
          return `
            <div class="friend-task${running ? " running" : ""}" data-task-name="${escapeHtml(task.name)}">
              <div class="friend-task-head">
                <span class="friend-task-name">${escapeHtml(task.name)}${running ? ` <span class="friend-task-live">working</span>` : ""}</span>
              </div>
              ${taskScaleHtml || `<span class="friend-task-value">—</span>`}
            </div>`;
        }).join("")}
        </div>
      </div>`
    : "";

  return `
    <div class="friend-card ${status.working ? "working" : ""}" data-friend-uid="${uid}">
      <div class="friend-card-head">
        <div class="friend-identity">
          <span class="friend-avatar">${initial}</span>
          <div class="friend-identity-text">
            <div class="friend-name">${displayName}</div>
            <div class="friend-status ${status.working ? "working" : ""}">${statusLabel}</div>
          </div>
        </div>
        <div class="friend-card-actions">
          <button type="button" class="btn btn-secondary btn-sm friend-remove-btn" data-action="remove-friend" data-friend-uid="${uid}">Remove</button>
        </div>
      </div>
      ${errorHtml}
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
      <button type="button" class="btn btn-secondary" id="friends-retry-btn">Try again</button>`;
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
    </div>

    ${addMessage ? `<div class="friends-add-status ${addError ? "friends-error" : ""}" id="friends-add-status">${escapeHtml(addMessage)}</div>` : `<div class="friends-add-status" id="friends-add-status"></div>`}

    <div class="friends-list">
      <div class="friends-section-title">Friends (${friends.length})</div>
      ${listError}
      ${friendsHtml}
    </div>`;
}

async function saveDisplayName(service, clean, seq) {
  if (!service || !nameEditorMounted) return;
  const state = service.getState?.();
  if (!state || !state.uid || state.status !== "ready") return;
  const result = await service.updateDisplayName(clean);
  if (!nameEditorMounted || seq !== nameSaveSeq) return;
  const after = service.getState?.();
  if (!after || !after.uid || after.status !== "ready") return;
  if (result?.ok) {
    nameStatus = "saved";
    nameMessage = "";
    nameDraft = null;
    const input = document.getElementById("friends-display-name-input");
    if (input && input.value !== clean && sanitizeDisplayName(input.value, "") === clean) {
      input.value = clean;
    }
    paintNameStatus();
  } else {
    nameStatus = "error";
    nameMessage = result?.message || "Could not update your name.";
    paintNameStatus();
  }
}

function wireNameEditor(state, host) {
  if (!state || !state.uid || state.status !== "ready") return;
  const service = friendsService();
  const profile = state.profile || {};
  const nameInput = host.querySelector("#friends-display-name-input");
  nameInput?.addEventListener("input", () => {
    if (!nameInput) return;
    nameDraft = nameInput.value;
    clearNameSaveTimer();
    nameSaveSeq += 1;
    const seq = nameSaveSeq;
    const clean = sanitizeDisplayName(nameDraft, "");
    if (!clean) {
      // Keep the spinner up while waiting for a pause in typing, then flag the
      // empty name with the cross.
      nameStatus = "saving";
      nameMessage = "";
      paintNameStatus();
      nameSaveTimer = setTimeout(() => {
        nameSaveTimer = null;
        nameStatus = "error";
        nameMessage = "Enter a display name up to 32 characters.";
        paintNameStatus();
      }, NAME_SAVE_DELAY);
      return;
    }
    const currentName = sanitizeDisplayName(
      service?.getState?.()?.profile?.displayName || profile.displayName || "",
      "",
    );
    if (clean === currentName) {
      nameStatus = "idle";
      nameMessage = "";
      paintNameStatus();
      return;
    }
    nameStatus = "saving";
    nameMessage = "";
    paintNameStatus();
    nameSaveTimer = setTimeout(() => {
      nameSaveTimer = null;
      saveDisplayName(service, clean, seq);
    }, NAME_SAVE_DELAY);
  });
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

  // Reuse the same ring-to-bar morph animation and hover/collapse behavior as
  // the main task list.
  for (const row of panel.querySelectorAll(".task-progress-row")) {
    row.addEventListener("click", (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      toggleProgressGroup(row);
    });
  }
  attachProgressHover(panel, ".task-progress-list", ".friend-task");

  for (const button of panel.querySelectorAll(".friend-remove-btn")) {
    button.addEventListener("click", async () => {
      const friendUid = button.getAttribute("data-friend-uid") || "";
      if (!friendUid) return;
      const card = button.closest(".friend-card");
      const name = card?.querySelector(".friend-name")?.textContent || "this friend";
      const confirmed = typeof confirm === "function"
        ? confirm(`Remove ${name} from your friends?`)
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
  const modal = document.getElementById("modal");
  if (modal?.classList.contains("active")) closeModal("modal");
  const { message = "", isError = false } = options || {};
  showModal({
    title: "Friends",
    bodyHtml: '<div id="friends-panel" class="friends-panel"></div>',
    submitLabel: "Close",
    onSubmit: () => closeModal("modal"),
    onClose: () => unmountFriendsPanel(),
  });
  const cancel = document.getElementById("modal-cancel");
  if (cancel) cancel.style.display = "none";
  mountFriendsPanel({ message, isError, reset: true });
  return true;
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
      const name = result.friend?.data?.displayName || formatFriendCode(code);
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
