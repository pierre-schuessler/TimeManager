// Objectives UI. Two-pane modal opened from the top bar:
// objectives left, task/subtask tree right. Cards are created, renamed
// (double-click the name) and deleted (trash can) inline; work is linked by
// dragging. Cards nest inside their parent card; dragging a nested card
// outside any card unnests it. There is no progress display anywhere.
// Objectives with no linked work save anyway and show a warning state;
// loading the modal prunes links to deleted tasks/subtasks.
//
// Persistence goes through the shared store's "objectives" section (local
// signed-out, Firebase signed-in) — identical online and offline. Every
// mutation re-reads the store cache first, so a card rendered from a merged
// snapshot never overwrites newer saved state with stale links.

import { escapeHtml } from "../core/tasks.js";
import {
  normalizeObjectiveVariant,
  hasWorkBeneath,
  nestableObjectiveIds,
  rootObjectives,
  linkKey,
  addLink,
  removeLink,
  linkLabel,
  pruneLinks,
} from "../core/objectives.js";
import {
  readObjectiveVariant,
  saveObjectiveVariant,
} from "../io/objectives.js";
import { getSafeIsoString } from "../core/dates.js";
import { app, tasksMap, sortedTasks } from "./context.js";
import { showModal, closeModal, Tooltip } from "./modal.js";

export const NO_LINK_WARNING =
  "If you don't work for it, it won't happen — link a task or subtask (or nest an objective that does).";

// Tooltip shown by the warning triangle: bold headline + quiet instruction.
export const NO_LINK_TOOLTIP_HTML =
  `<div style="font-weight:700;font-size:1em;color:#b91c1c;margin-bottom:4px;">If you don't work for it, it won't happen.</div>` +
  `<div style="font-size:0.88em;color:#64748b;line-height:1.4;">Drag a task, subtask, or another objective onto this card to link it.</div>`;

// Tooltip shown by the ⓘ at the top of the modal: what objectives are.
export const OBJECTIVE_INFO_TOOLTIP_HTML =
  `<div style="font-weight:700;font-size:1em;color:#1d4ed8;margin-bottom:4px;">What are objectives?</div>` +
  `<div style="font-size:0.88em;color:#334155;line-height:1.5;">Objectives are the bigger destinations your tasks point toward — goals like “Get fit” or “Read more”. Create one, then drag tasks, subtasks, or other objectives onto it to link the work that will get you there. Make sure you always link one way towards your objective so you can make some real progress. When you sign in, your objectives sync with your account and are available on every device.</div>`;

// Accepted for API compatibility; the two-pane modal is the only interface.
let activeVariant = normalizeObjectiveVariant(null);
let variantLoaded = false;

export function getObjectiveVariant() {
  if (!variantLoaded) {
    activeVariant = readObjectiveVariant();
    variantLoaded = true;
  }
  return activeVariant;
}

export function setObjectiveVariant(value) {
  activeVariant = saveObjectiveVariant(value);
  variantLoaded = true;
  renderObjectivesHosts();
  return activeVariant;
}

export const VARIANT_HOSTS = { modal: [] };

export function objectivesForCurrentTasks() {
  return Object.values(currentObjectives()).sort((a, b) => a.title.localeCompare(b.title));
}

/** Stored objectives from the synced store section (cache may be null until loaded). */
function storedObjectives() {
  return app.store?.getState()?.objectives || {};
}

/** Persist through the store: local backend signed-out, Firebase signed-in. */
function persistObjective(objective) {
  const promise = app.store?.saveObjective?.(objective);
  if (promise?.catch) promise.catch((error) => console.error("objective save failed:", error));
  return promise;
}

function persistObjectivesMap(objectives) {
  const promise = app.store?.saveObjectives?.(objectives);
  if (promise?.catch) promise.catch((error) => console.error("objectives save failed:", error));
  return promise;
}

function persistDeleteObjective(id) {
  const promise = app.store?.deleteObjective?.(id);
  if (promise?.catch) promise.catch((error) => console.error("objective delete failed:", error));
  return promise;
}

function prunedObjectives(stored, tasks) {
  const pruned = {};
  let changed = false;
  for (const objective of Object.values(stored || {})) {
    const links = pruneLinks(objective.links, tasks);
    pruned[objective.id] = links.length === (objective.links || []).length
      ? objective
      : { ...objective, links };
    if (pruned[objective.id] !== objective) changed = true;
  }
  return { pruned, changed };
}

function currentObjectives() {
  // Display-side prune only: drop links to tasks deleted since they were
  // saved. Persisting happens once at modal open (see below), never from a
  // render — a render-time whole-map write could clobber a concurrent
  // remote edit with a stale snapshot.
  return prunedObjectives(storedObjectives(), tasksMap()).pruned;
}

function persistPrunedObjectives() {
  const { pruned, changed } = prunedObjectives(storedObjectives(), tasksMap());
  if (changed) persistObjectivesMap(pruned);
  return pruned;
}

function tasksById() {
  return tasksMap();
}

function newObjectiveId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `obj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const TRASH_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;

// ---------- two-pane objectives modal ----------
// Left: objectives (created and renamed inline, nested cards render inside
// their parent). Right: the task/subtask tree — drag any row onto an
// objective. Dragging an objective onto another nests it; dragging a nested
// objective anywhere outside a card unnests it.
// A brand-new card is a draft living only in memory until it is titled;
// once named it persists (in warning state if still unlinked).

const boardDrafts = new Map(); // id -> draft objective (not yet saved)
let managerEditingId = null;
const DROP_TYPE = "application/x-time-manager-objective-link";

function mgrPayloadLabel(payload) {
  if (!payload) return "";
  const tasks = tasksById();
  if (payload.kind === "task") return tasks[payload.taskId]?.name || "that task";
  if (payload.kind === "subtask") return linkLabel({ taskId: payload.taskId, subtaskId: payload.subtaskId }, tasks);
  if (payload.kind === "objective") return mergedObjectives()[payload.objectiveId]?.title || "that objective";
  return "";
}

/**
 * Opening the modal (and every refresh) reconciles stored objectives with the
 * current task list: links to deleted tasks/subtasks are removed and written
 * back — and the same pruning is applied to in-memory drafts, so a stale
 * draft cannot resurrect a dead link when it later saves.
 */
function pruneDraftLinks() {
  const tasks = tasksMap();
  for (const draft of boardDrafts.values()) {
    draft.links = pruneLinks(draft.links || [], tasks);
  }
}

function mergedObjectives() {
  pruneDraftLinks();
  const all = { ...currentObjectives() };
  for (const draft of boardDrafts.values()) all[draft.id] = draft;
  return all;
}

/**
 * Persist a draft. Warning-state (work-less) objectives save like any other
 * now, so the only blocker is a missing title — an untitled inline draft
 * stays a draft until it gets a name.
 */
function finishDraft(id) {
  const draft = boardDrafts.get(id);
  if (!draft || !(draft.title || "").trim()) return null;
  const ts = getSafeIsoString(new Date());
  // The store cache updates synchronously inside saveObjective, so the
  // normalized copy is read back from the cache right after kicking off the
  // persist; treat "present in cache" as saved.
  persistObjective({
    id: draft.id,
    title: (draft.title || "").trim(),
    notes: draft.notes || "",
    links: pruneLinks((draft.links || []).map((l) => ({ ...l })), tasksMap()),
    subObjectives: [...(draft.subObjectives || [])],
    createdAt: draft.createdAt || ts,
    updatedAt: ts,
  });
  const saved = storedObjectives()[id] || null;
  if (saved) boardDrafts.delete(id);
  return saved;
}

function managerCardHtml(objective, all, seen = new Set()) {
  const tasks = tasksById();
  const draft = boardDrafts.has(objective.id);
  const path = new Set(seen); path.add(objective.id);
  const linksHtml = (objective.links || []).map((link) =>
    `<span class="objective-chip board-chip">${escapeHtml(linkLabel(link, tasks))}<button type="button" class="objective-chip-remove" data-mgr-remove-link="${escapeHtml(linkKey(link))}" data-mgr-objective-id="${escapeHtml(objective.id)}" aria-label="Remove link">×</button></span>`
  ).join("");
  const childrenHtml = (objective.subObjectives || []).map((subId) => {
    const child = all[subId];
    if (!child || path.has(subId)) return "";
    return `<li class="objective-nested-child">${managerCardHtml(child, all, path)}</li>`;
  }).join("");
  // Warning state only when the card has neither linked work nor a nested
  // objective — having a child objective counts as covered on its own. While
  // the card's name is being edited it never warns (warning returns on commit
  // if still unlinked).
  const hasNested = (objective.subObjectives || []).some((subId) => Boolean(all[subId]) && !path.has(subId));
  const editing = managerEditingId === objective.id;
  const valid = editing || hasWorkBeneath(objective, all) || hasNested;
  const titleHtml = editing
    ? `<input class="objective-board-title-input" data-mgr-title-input="${escapeHtml(objective.id)}" value="${escapeHtml(objective.title || "")}" placeholder="Objective name" autocomplete="off">`
    : `<strong class="objective-title board-title" data-mgr-title="${escapeHtml(objective.id)}" title="Double-click to rename">${escapeHtml(objective.title)}</strong>`;
  return `<div class="objective-card board-card${draft ? " board-card-draft" : ""}${valid ? "" : " board-card-invalid"}" data-mgr-card="${escapeHtml(objective.id)}" draggable="true" data-mgr-drag-objective="${escapeHtml(objective.id)}">
    <div class="objective-card-head">
      <span class="mgr-grip" aria-hidden="true">⋮⋮</span>
      <div class="objective-card-main">
        ${titleHtml}
        ${linksHtml ? `<div class="objective-chips board-chips">${linksHtml}</div>` : ""}
        ${objective.notes ? `<div class="objective-notes">${escapeHtml(objective.notes)}</div>` : ""}
        ${valid ? "" : `<div class="mgr-drop-slot" aria-hidden="true">↓ Drop here</div>`}
      </div>
      <div class="objective-actions">
        ${valid ? "" : `<span class="mgr-warn" role="alert" tabindex="0" data-mgr-warn aria-label="${escapeHtml(NO_LINK_WARNING)}">⚠</span>`}
        <button type="button" class="mgr-trash" data-mgr-action="delete" data-mgr-objective-id="${escapeHtml(objective.id)}" aria-label="Delete objective" title="Delete objective">${TRASH_SVG}</button>
      </div>
    </div>
    ${childrenHtml ? `<ul class="objective-children">${childrenHtml}</ul>` : ""}
  </div>`;
}

function managerTreeHtml() {
  const tasks = sortedTasks();
  if (!tasks.length) return `<p class="objective-empty">No tasks yet.</p>`;
  return tasks.map((task) => {
    const subs = Object.values(task.subtasks || {})
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const subRows = subs.map((sub) =>
      `<div class="mgr-tree-row mgr-tree-sub" draggable="true" data-mgr-subtask-task="${escapeHtml(task.id)}" data-mgr-subtask="${escapeHtml(sub.id)}"><span class="mgr-tree-grip" aria-hidden="true">⋮⋮</span><span class="mgr-tree-name">${escapeHtml(sub.name || "Untitled subtask")}</span></div>`
    ).join("");
    return `<div class="mgr-tree-group">
      <div class="mgr-tree-row mgr-tree-task" draggable="true" data-mgr-task="${escapeHtml(task.id)}"><span class="mgr-tree-grip" aria-hidden="true">⋮⋮</span><span class="mgr-tree-name">${escapeHtml(task.name || "Untitled task")}</span></div>
      ${subs.length ? `<div class="mgr-tree-children">${subRows}</div>` : ""}
    </div>`;
  }).join("");
}

function managerShellHtml() {
  const all = mergedObjectives();
  const roots = rootObjectives(all).sort((a, b) => String(a.title).localeCompare(String(b.title)));
  return `<div class="objectives-manager">
    <div class="mgr-left">
      <div class="objective-list board-list mgr-list">
        <div class="task mgr-add-objective" id="mgr-add-objective" role="button" tabindex="0" style="text-align:center;cursor:pointer;">+ New objective</div>
        ${roots.length ? roots.map((o) => managerCardHtml(o, all)).join("") : `<p class="objective-empty">No objectives yet.</p>`}
      </div>
    </div>
    <div class="mgr-right">
      <div class="mgr-pane-head"><strong>Tasks &amp; subtasks</strong></div>
      <div class="mgr-tree">${managerTreeHtml()}</div>
    </div>
  </div>`;
}

function refreshManager() {
  const host = document.getElementById("objectives-manager-host");
  if (!host) return;
  mgrDemoStop();
  host.innerHTML = managerShellHtml();
  mgrDemoSchedule();
  host.querySelectorAll("[data-mgr-warn]").forEach((el) => Tooltip.bind(el, NO_LINK_TOOLTIP_HTML));
  if (managerEditingId) {
    const input = [...host.querySelectorAll("[data-mgr-title-input]")]
      .find((el) => el.getAttribute("data-mgr-title-input") === managerEditingId);
    input?.focus?.();
    input?.select?.();
  }
  renderObjectivesHosts();
}

function mgrCommitTitle(id, rawTitle) {
  const title = (rawTitle || "").trim();
  const draft = boardDrafts.get(id);
  if (draft) {
    draft.title = title || draft.title || "Untitled objective";
    finishDraft(id);
    return;
  }
  const objective = storedObjectives()[id];
  if (!objective || !title || title === objective.title) return;
  persistObjective({ ...objective, title, updatedAt: getSafeIsoString(new Date()) });
}

function mgrStartEdit(id) {
  managerEditingId = id;
  refreshManager();
}

/** Remove `childId` from every parent's subObjectives (unnest). Drafts stay drafts. Always re-reads the store cache. */
function mgrUnnest(childId) {
  let changed = false;
  for (const draft of boardDrafts.values()) {
    if ((draft.subObjectives || []).includes(childId)) {
      draft.subObjectives = draft.subObjectives.filter((s) => s !== childId);
      changed = true;
    }
  }
  const stored = storedObjectives();
  for (const objective of Object.values(stored)) {
    if ((objective.subObjectives || []).includes(childId)) {
      const next = { ...objective, subObjectives: objective.subObjectives.filter((s) => s !== childId) };
      persistObjective(next);
      if (storedObjectives()[next.id]) changed = true;
    }
  }
  return changed;
}

function mgrApplyDrop(targetId, payload) {
  if (!payload || !targetId || payload.objectiveId === targetId) return false;
  const draft = boardDrafts.get(targetId);

  if (payload.kind === "task" || payload.kind === "subtask") {
    const link = payload.kind === "task"
      ? { taskId: payload.taskId }
      : { taskId: payload.taskId, subtaskId: payload.subtaskId };
    if (!link.taskId || (payload.kind === "subtask" && !link.subtaskId)) return false;
    if (draft) {
      draft.links = addLink(draft.links || [], link);
      return Boolean(finishDraft(targetId));
    }
    // Re-read: never write a stale snapshot over newer saved links.
    const target = storedObjectives()[targetId];
    if (!target) return false;
    const nextLinks = addLink(target.links || [], link);
    if (JSON.stringify(nextLinks) === JSON.stringify(target.links || [])) return false;
    persistObjective({ ...target, links: nextLinks, updatedAt: getSafeIsoString(new Date()) });
    return Boolean(storedObjectives()[targetId]);
  }

  if (payload.kind === "objective") {
    const draggedId = payload.objectiveId;
    // A still-unnamed draft cannot be nested yet (no title to save under);
    // a named one is saved first so the nest persists from storage.
    if (boardDrafts.has(draggedId) && !finishDraft(draggedId)) return false;
    const all = mergedObjectives();
    if (!all[draggedId]) return false;
    if (!nestableObjectiveIds(all, draggedId).includes(targetId)) return false;
    if (draft) {
      draft.subObjectives = [...new Set([...(draft.subObjectives || []), draggedId])];
      return Boolean(finishDraft(targetId));
    }
    const target = storedObjectives()[targetId];
    if (!target) return false;
    if ((target.subObjectives || []).includes(draggedId)) return false;
    const next = { ...target, subObjectives: [...new Set([...(target.subObjectives || []), draggedId])] };
    persistObjective({ ...next, updatedAt: getSafeIsoString(new Date()) });
    return Boolean(storedObjectives()[targetId]);
  }
  return false;
}

function mgrPayloadFromEvent(event) {
  try {
    const raw = event.dataTransfer?.getData(DROP_TYPE);
    if (raw) return JSON.parse(raw);
  } catch { /* dataset fallback below */ }
  const dragging = document.querySelector("[data-mgr-dragging]");
  if (!dragging) return null;
  if (dragging.dataset.mgrSubtask) return { kind: "subtask", taskId: dragging.dataset.mgrSubtaskTask, subtaskId: dragging.dataset.mgrSubtask };
  if (dragging.dataset.mgrTask) return { kind: "task", taskId: dragging.dataset.mgrTask };
  if (dragging.dataset.mgrDragObjective) return { kind: "objective", objectiveId: dragging.dataset.mgrDragObjective };
  return null;
}

// Whether the pointer was last seen over the manager during the current
// drag. A drag released outside the modal gets no drop event; dragend then
// tells us it was never handled AND the pointer had left scope.
let mgrDragPtrInside = false;
// Document-level dragover listener (added on dragstart, removed on dragend)
// so the ghost pill keeps following outside the modal and inside/outside is
// tracked from the actual event target — dragover only fires somewhere near
// the pointer somewhere, dragleave/relatedTarget is unreliable for this.
let mgrDocDragOver = null;

function mgrClearDragMarks() {
  mgrDragPtrInside = false;
  if (mgrDocDragOver) { document.removeEventListener("dragover", mgrDocDragOver, true); mgrDocDragOver = null; }
  document.querySelectorAll("[data-mgr-dragging]").forEach((el) => {
    el.removeAttribute("data-mgr-dragging");
    el.removeAttribute("data-mgr-handled");
    el.classList.remove("board-dragging");
  });
  document.body?.classList?.remove("mgr-dragging");
  document.querySelectorAll(".board-drop-hover, .mgr-drop-target, .mgr-drop-excluded").forEach((t) => {
    t.classList.remove("board-drop-hover", "mgr-drop-target", "mgr-drop-excluded");
  });
}



// ---------- ghost demo ----------
// While a warning card sits untouched, a translucent clone of the next real
// item drifts from it toward the *topmost* warning card's drop slot, then
// fades — every 5s, in a cycle: 1st task, 1st subtask, 1st other objective
// (warning-state objectives count as sources too, as long as they aren't the
// target card), 2nd task, 2nd subtask, … Purely visual: pointer-events none,
// no state changes. Any input stops the current round and restarts the 5s
// idle clock; the cycle index survives refreshes. Fulfilling the top warning
// card simply moves the target to the next warning card down the list.
let mgrDemoTimer = null;
let mgrDemoGhost = null;
let mgrDemoRaf = null;
let mgrDemoFadeTimer = null;
let mgrDemoIndex = 0; // position in the per-round source cycle

function mgrDemoSources(host, warnCard) {
  const warnId = warnCard?.getAttribute("data-mgr-card");
  const tasks = [...host.querySelectorAll("[data-mgr-task]")];
  const subs = [...host.querySelectorAll("[data-mgr-subtask]")];
  const others = [...host.querySelectorAll("[data-mgr-drag-objective]")]
    .filter((el) => el.getAttribute("data-mgr-drag-objective") !== warnId);
  const sources = [];
  const rounds = Math.max(tasks.length, subs.length, others.length);
  for (let i = 0; i < rounds; i += 1) {
    if (tasks[i]) sources.push(tasks[i]);
    if (subs[i]) sources.push(subs[i]);
    if (others[i]) sources.push(others[i]);
  }
  return sources;
}

function mgrDemoStop() {
  if (mgrDemoTimer) { clearTimeout(mgrDemoTimer); mgrDemoTimer = null; }
  if (mgrDemoFadeTimer) { clearTimeout(mgrDemoFadeTimer); mgrDemoFadeTimer = null; }
  if (mgrDemoRaf) { cancelAnimationFrame(mgrDemoRaf); mgrDemoRaf = null; }
  mgrDemoGhost?.remove();
  mgrDemoGhost = null;
}

function mgrModalOpen() {
  return Boolean(document.getElementById("modal")?.classList.contains("active"));
}

function mgrDemoSchedule() {
  mgrDemoStop();
  // Never arm the demo while the objectives modal is closed.
  if (!mgrModalOpen()) return;
  mgrDemoTimer = setTimeout(mgrDemoPlay, 5000);
}

function mgrDemoPlay() {
  mgrDemoTimer = null;
  // Modal closed mid-cycle: stop entirely; reopening re-arms via bindManager.
  if (!mgrModalOpen()) return;
  const host = document.getElementById("objectives-manager-host");
  const warnCard = host?.querySelector(".board-card-invalid");
  const slot = warnCard?.querySelector(".mgr-drop-slot") || warnCard;
  if (!host || !warnCard || !slot || document.querySelector("[data-mgr-dragging]")) {
    mgrDemoSchedule();
    return;
  }
  const sources = mgrDemoSources(host, warnCard);
  if (!sources.length) {
    mgrDemoSchedule();
    return;
  }
  const source = sources[mgrDemoIndex % sources.length];
  mgrDemoIndex += 1;
  const isObjectiveDrag = Boolean(source.getAttribute?.("data-mgr-drag-objective"));
  // Make sure the source row/card is actually visible (the tree/list can be
  // scrolled) — otherwise the ghost starts off-screen and looks like nothing
  // triggered. Instant scroll so no visible jump of the real UI.
  source.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  const sRect = source.getBoundingClientRect();
  const tRect = slot.getBoundingClientRect();
  const inView = (r) => r.width > 0 && r.height > 0
    && r.bottom > 0 && r.right > 0
    && r.top < (window.innerHeight || 0) && r.left < (window.innerWidth || 0);
  if (!inView(sRect) || !inView(tRect)) { mgrDemoSchedule(); return; }
  const clone = source.cloneNode(true);
  clone.removeAttribute("draggable");
  clone.removeAttribute("data-mgr-dragging");
  clone.classList.remove("board-dragging");
  Object.assign(clone.style, {
    position: "fixed", margin: "0", pointerEvents: "none", zIndex: "99999",
    left: `${sRect.left}px`, top: `${sRect.top}px`,
    width: `${Math.min(sRect.width, 320)}px`, opacity: "0",
    transition: "opacity 350ms ease",
  });
  document.body.appendChild(clone);
  mgrDemoGhost = clone;
  requestAnimationFrame(() => { clone.style.opacity = "0.35"; });
  const start = performance.now();
  const DURATION = 1600;
  const tick = (now) => {
    if (mgrDemoGhost !== clone) return;
    const t = Math.min((now - start) / DURATION, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    // Objective→objective drags only: land 25% of the slot's width left of
    // center. Task/subtask drags land centered on the slot.
    const endX = tRect.left + tRect.width / 2 - (isObjectiveDrag ? tRect.width * 0.25 : 0) - 60;
    const x = sRect.left + (endX - sRect.left) * eased;
    const y = sRect.top + (tRect.top + 6 - sRect.top) * eased;
    clone.style.left = `${x}px`;
    clone.style.top = `${y}px`;
    if (t < 1) {
      mgrDemoRaf = requestAnimationFrame(tick);
    } else {
      // Arrived: hold on the drop slot, then fade out before removal — never
      // delete instantly at full visibility. Keep mgrDemoGhost set during the
      // fade so a user input (mgrDemoStop) still cancels it promptly.
      mgrDemoRaf = null;
      clone.style.transition = "opacity 600ms ease";
      requestAnimationFrame(() => { if (mgrDemoGhost === clone) clone.style.opacity = "0"; });
      if (mgrDemoFadeTimer) clearTimeout(mgrDemoFadeTimer);
      mgrDemoFadeTimer = setTimeout(() => {
        mgrDemoFadeTimer = null;
        if (mgrDemoGhost === clone) {
          clone.remove();
          mgrDemoGhost = null;
        }
        mgrDemoSchedule();
      }, 650);
    }
  };
  mgrDemoRaf = requestAnimationFrame(tick);
}

function bindManager(scope) {
  if (!scope) return;
  mgrDemoSchedule();
  const cancelDemo = () => mgrDemoStop();
  scope.addEventListener("pointerdown", cancelDemo, true);
  scope.addEventListener("touchstart", cancelDemo, true);
  scope.addEventListener("keydown", cancelDemo, true);
  scope.addEventListener("dragstart", cancelDemo, true);

  scope.addEventListener("click", (event) => {
    if (event.target?.closest?.("#mgr-add-objective")) {
      const id = newObjectiveId();
      boardDrafts.set(id, { id, title: "", links: [], subObjectives: [], notes: "", createdAt: getSafeIsoString(new Date()) });
      mgrStartEdit(id);
      return;
    }
    const removeLinkBtn = event.target?.closest?.("[data-mgr-remove-link]");
    if (removeLinkBtn) {
      const id = removeLinkBtn.getAttribute("data-mgr-objective-id");
      const key = removeLinkBtn.getAttribute("data-mgr-remove-link");
      const [taskId, subtaskId] = key.split(":");
      const saved = storedObjectives()[id];
      const draft = boardDrafts.get(id);
      const source = draft || saved;
      if (!source) return;
      const link = subtaskId ? { taskId, subtaskId } : { taskId };
      const nextLinks = removeLink(source.links || [], link);
      if (draft) {
        draft.links = nextLinks;
        finishDraft(id);
      } else {
        // Removing the last link just enters warning state — it saves.
        persistObjective({ ...source, links: nextLinks, updatedAt: getSafeIsoString(new Date()) });
      }
      refreshManager();
      return;
    }
    const del = event.target?.closest?.('[data-mgr-action="delete"]');
    if (del) {
      const id = del.getAttribute("data-mgr-objective-id");
      const title = mergedObjectives()[id]?.title || "this objective";
      if (confirm(`Delete "${title}"?`)) {
        boardDrafts.delete(id);
        persistDeleteObjective(id);
        refreshManager();
      }
    }
    // No click-to-rename: single clicks select/drag; double-click renames.
  });

  scope.addEventListener("dblclick", (event) => {
    const title = event.target?.closest?.("[data-mgr-title]");
    if (title) mgrStartEdit(title.getAttribute("data-mgr-title"));
  });

  scope.addEventListener("focusout", (event) => {
    const input = event.target?.closest?.("[data-mgr-title-input]");
    if (!input) return;
    const id = input.getAttribute("data-mgr-title-input");
    if (managerEditingId !== id) return;
    mgrCommitTitle(id, input.value);
    managerEditingId = null;
    refreshManager();
  });

  scope.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target?.closest?.("#mgr-add-objective")) {
      event.preventDefault();
      event.target.closest("#mgr-add-objective").click();
      return;
    }
    const input = event.target?.closest?.("[data-mgr-title-input]");
    if (input) {
      if (event.key === "Enter") { event.preventDefault(); input.blur(); }
      if (event.key === "Escape") { managerEditingId = null; refreshManager(); }
      return;
    }
  });

  scope.addEventListener("dragstart", (event) => {
    if (event.target?.closest?.("input, textarea, button")) return;
    const source = event.target?.closest?.("[data-mgr-task], [data-mgr-subtask], [data-mgr-drag-objective]");
    if (!source) return;
    let payload = null;
    if (source.dataset.mgrSubtask) {
      source.setAttribute("data-mgr-dragging", "subtask");
      payload = { kind: "subtask", taskId: source.dataset.mgrSubtaskTask, subtaskId: source.dataset.mgrSubtask };
    } else if (source.dataset.mgrTask) {
      source.setAttribute("data-mgr-dragging", "task");
      payload = { kind: "task", taskId: source.dataset.mgrTask };
    } else {
      source.setAttribute("data-mgr-dragging", "objective");
      payload = { kind: "objective", objectiveId: source.dataset.mgrDragObjective };
    }
    source.classList.add("board-dragging");
    mgrDragPtrInside = true;
    mgrDocDragOver = (ev) => {
      const host = document.getElementById("objectives-manager-host");
      mgrDragPtrInside = Boolean(host?.contains(ev.target));
    };
    document.addEventListener("dragover", mgrDocDragOver, true);
    document.body?.classList?.add("mgr-dragging");
    document.querySelectorAll("[data-mgr-card]").forEach((card) => {
      if (payload.kind === "objective" && card.getAttribute("data-mgr-card") === payload.objectiveId) card.classList.add("mgr-drop-excluded");
      else card.classList.add("mgr-drop-target");
    });
    // The dragged thing itself, at lower opacity, follows the cursor: a
    // clone of the source row/card as the drag image (no separate label
    // pill). Clamped width so a wide objective card stays followable.
    try {
      const clone = source.cloneNode(true);
      clone.removeAttribute("data-mgr-dragging");
      clone.removeAttribute("id");
      clone.classList.remove("board-dragging");
      const rect = source.getBoundingClientRect();
      clone.style.cssText = `position:fixed;top:-10000px;left:-10000px;margin:0;opacity:0.55;pointer-events:none;width:${Math.min(rect.width || 260, 320)}px;z-index:99999;`;
      document.body.appendChild(clone);
      event.dataTransfer.setDragImage(clone, Math.min(event.offsetX || 16, 160), Math.min(event.offsetY || 16, 40));
      requestAnimationFrame(() => clone.remove());
    } catch { /* native ghost stays */ }
    try {
      event.dataTransfer.setData(DROP_TYPE, JSON.stringify(payload));
      event.dataTransfer.effectAllowed = "copy";
    } catch { /* dataset fallback */ }
  });

  // dragend fires on the source wherever the drag ends. If the drop handler
  // ran, it already decided (nest / unnest / link). If an objective drag ends
  // unhandled with the pointer last seen OUTSIDE the manager — released out
  // in the page, where no drop event reaches us — unnest it. Esc-cancel and
  // drop-back-on-start keep the pointer inside, so they change nothing.
  scope.addEventListener("dragend", () => {
    const dragging = document.querySelector("[data-mgr-dragging]");
    const objectiveId = dragging?.dataset.mgrDragObjective || null;
    const handled = Boolean(dragging?.dataset.mgrHandled);
    const outside = !mgrDragPtrInside;
    mgrClearDragMarks();
    if (objectiveId && !handled && outside && mgrUnnest(objectiveId)) refreshManager();
  });

  // Allow a drop anywhere in the manager: dropping an objective outside a
  // card unnests it, so the whole surface (not just cards) must accept dragover.
  scope.addEventListener("dragover", (event) => {
    const card = event.target?.closest?.("[data-mgr-card]");
    if (card) {
      event.preventDefault();
      card.classList.add("board-drop-hover");
      return;
    }
    const dragging = document.querySelector("[data-mgr-dragging]");
    if (dragging?.dataset.mgrDragObjective) event.preventDefault();
  });

  scope.addEventListener("dragleave", (event) => {
    const card = event.target?.closest?.("[data-mgr-card]");
    if (card && !(event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) {
      card.classList.remove("board-drop-hover");
    }
  });

  scope.addEventListener("drop", (event) => {
    const dragging = document.querySelector("[data-mgr-dragging]");
    if (dragging) dragging.dataset.mgrHandled = "true";
    const payload = mgrPayloadFromEvent(event);
    const card = event.target?.closest?.("[data-mgr-card]");
    event.preventDefault();
    if (card) {
      card.classList.remove("board-drop-hover");
      if (mgrApplyDrop(card.getAttribute("data-mgr-card"), payload)) refreshManager();
    } else if (payload?.kind === "objective") {
      // Outside any card: not nested under the objective it was dragged from.
      if (mgrUnnest(payload.objectiveId)) refreshManager();
    }
    mgrClearDragMarks();
  });
}

let objectivesStoreSubscribed = false;

function subscribeObjectivesStore() {
  if (objectivesStoreSubscribed || !app.store?.onChange) return;
  objectivesStoreSubscribed = true;
  app.store.onChange((state, meta) => {
    // Live-update an open modal when the objectives section changes under
    // it — a remote edit from another device. Local writes already refresh
    // themselves, and the lazy section load is awaited at open time, so
    // only remote notifications re-render here. Never mid-drag/-edit.
    if (meta?.source !== "remote") return;
    if (!document.getElementById("objectives-manager-host")) return;
    if (document.querySelector("[data-mgr-dragging]")) return;
    if (managerEditingId) return;
    refreshManager();
  });
}

export async function openObjectivesManager() {
  subscribeObjectivesStore();
  managerEditingId = null;
  // The objectives section loads lazily into the store cache; after a page
  // refresh the first open would otherwise render an empty cache ("No
  // objectives yet") until the load landed. Wait for it before rendering.
  // (Local reads are near-instant; signed-in reads come via the section
  // watcher's first snapshot or this one-shot load.)
  try {
    await app.store?.ensureSection?.("objectives");
  } catch {
    // Render with whatever is cached rather than blocking the modal.
  }
  // Reconcile with the current tasks at load: drop (and persist the removal
  // of) any links to tasks/subtasks that no longer exist.
  persistPrunedObjectives();
  mgrDemoStop();
  showModal({
    title: "Objectives",
    bodyHtml: `<div id="objectives-manager-host">${managerShellHtml()}</div>`,
    titleInfoHtml: OBJECTIVE_INFO_TOOLTIP_HTML,
    enterClassName: "mgr-modal-enter",
    submitLabel: "Close",
    onSubmit: () => closeModal("modal"),
    onClose: () => mgrDemoStop(),
    onOpen: () => {
      const cancel = document.getElementById("modal-cancel");
      if (cancel) cancel.style.display = "none";
      const scope = document.getElementById("objectives-manager-host");
      bindManager(scope);
      scope?.querySelectorAll("[data-mgr-warn]").forEach((el) => Tooltip.bind(el, NO_LINK_TOOLTIP_HTML));
    },
  });
}

// The two-pane modal above is the objectives interface. This stays a no-op
// cleaner for callers in main.js: legacy hosts hold nothing and the top-bar
// Objectives button stays visible.
export function renderObjectivesHosts() {
  for (const id of ["root-objectives", "objectives-strip-host", "objectives-float-host", "objectives-bottom-host"]) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = "";
  }
  document.body?.classList?.remove("objectives-bottom-open");
  document.getElementById("app-main")?.classList?.remove("objectives-strip-open", "objectives-panel-open");
  const headerBtn = document.getElementById("btn-objectives");
  if (headerBtn) headerBtn.style.display = "";
}

export function initObjectives() {
  getObjectiveVariant();
  renderObjectivesHosts();
  document.getElementById("btn-objectives")?.addEventListener("click", () => openObjectivesManager());
}

// ---------- Settings integration ----------
// The Objectives settings tab is now just a door into the modal (plus a
// note). The old per-objective list and layout picker are gone.

export function renderVariantPickerHtml() {
  return `<section class="style-section objective-variant-section" aria-labelledby="objective-variant-title">
    <div class="style-section-head">
      <h4 class="style-section-title" id="objective-variant-title">Objectives</h4>
    </div>
    <p class="objective-variant-note">Syncs with your account when signed in; stored on this device otherwise.</p>
    <button type="button" class="btn btn-primary" data-objective-open-manager>Open objectives</button>
  </section>`;
}

// Panel click delegation lives in theme.js (handlePanelClick); it calls this.
export function handleObjectivePanelClick(event) {
  const target = event?.target;
  if (!target || typeof target.closest !== "function") return false;
  if (target.closest("[data-objective-open-manager]")) {
    openObjectivesManager();
    return true;
  }
  return false;
}
