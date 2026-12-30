// Focus planner (opened from the Focus button beside Start timer in the
// focused task view) + countdown bar.
// Blocks form a vertical stack along one continuous axis line on the left:
// durations sit on the line, each block's task name is centred in its card.
// Change a block's length at its duration on the axis (steppers, type-in,
// drag to scrub, scroll, arrow keys), drag the ⠿ handle to reorder, and use
// the full-width Add button under the last block to
// append a Work or Rest block. Starting runs the blocks in order, switching
// tasks automatically at each boundary; the bar shows the live countdown.

import { app, tasksMap, sortedTasks } from "./context.js";
import { escapeHtml } from "../core/tasks.js";
import {
  normalizeFocusPlan,
  planTotalSeconds,
  planWorkSeconds,
  formatRemaining,
  formatMinutes,
  nextBusyClash,
} from "../core/focus.js";
import { toggleTask, getActiveFocus, stopTask, startTask, skipFocusBreak, skipFocusBlock, onFocusBlockChange, isActivelyWorking } from "../timer.js";
import { showModal, closeModal } from "./modal.js";
import { openFocusedTask, switchFocusedTask, closeFocusedTask } from "./focused.js";
import { slotStartTimeMs, dayKeyForDate } from "../core/agenda.js";

// Tooltip shown by the ⓘ next to the modal title: why use a focus plan,
// in one line — no how-to.
export const FOCUS_INFO_TOOLTIP_HTML =
  `<div style="font-size:0.88em;color:#334155;line-height:1.5;">Plan your whole work session before starting. Add a few breaks to get refreshed before continuing.</div>`;

const LS_KEY = "timemanager.focusPlan";
const STEP_SEC = 5 * 60; // dividers snap to 5-minute steps
const MAX_MIN = 480; // 8h total
const MAX_BLOCKS = 12;

function loadSavedPlan(taskId) {
  try {
    const raw = window.localStorage?.getItem(LS_KEY);
    if (!raw) return null;
    const plan = normalizeFocusPlan(JSON.parse(raw), taskId);
    return plan && plan.blocks.length ? plan : null;
  } catch {
    return null;
  }
}

function savePlan(plan) {
  try {
    window.localStorage?.setItem(LS_KEY, JSON.stringify(plan));
  } catch {}
}

// --- planner state (module-level so re-renders keep the draft)
let draftBlocks = null; // [{ taskId, workSec } | { break: true, workSec }]
let addOpen = false; // the "+ Add block" button expanded into Work / Rest
let plannerTaskId = null; // task the open modal was opened for
let busyStartsCache = null; // sorted busy-slot starts for the plan window

function defaultDraft(taskId) {
  const saved = loadSavedPlan(taskId);
  if (saved) {
    draftBlocks = saved.blocks.map((b) => ({ ...b }));
    return;
  }
  draftBlocks = [{ taskId, workSec: 25 * 60 }];
}

function totalMin() {
  return Math.round(planTotalSeconds({ blocks: draftBlocks }) / 60);
}

/** Load busy agenda slots covering the plan window (today + up to 8h ahead). */
async function loadBusyStarts() {
  try {
    const now = Date.now();
    const dayKeys = new Set([dayKeyForDate(new Date(now))]);
    dayKeys.add(dayKeyForDate(new Date(now + MAX_MIN * 60 * 1000)));
    const starts = [];
    for (const key of dayKeys) {
      await app.store?.ensureAgendaDay?.(key);
      const day = app.store?.getState?.()?.agendaDays?.[key] || {};
      for (const [slot, value] of Object.entries(day)) {
        if (value?.busy) starts.push(slotStartTimeMs(key, slot));
      }
    }
    starts.sort((a, b) => a - b);
    return starts;
  } catch {
    return [];
  }
}

function busyWarningHtml() {
  if (!draftBlocks || !busyStartsCache?.length) return "";
  const clash = nextBusyClash(busyStartsCache, Date.now(), planTotalSeconds({ blocks: draftBlocks }));
  if (!clash) return "";
  if (clash.runningNow) {
    return `<p class="focus-busy-warning" role="alert">⚠️ You're in a busy time right now — this plan runs into it.</p>`;
  }
  return `<p class="focus-busy-warning" role="alert">⚠️ You're busy in ${formatMinutes(clash.inSec)}, before this plan ends.</p>`;
}

function rerender() {
  const body = document.getElementById("modal-body");
  const task = plannerTaskId ? tasksMap()[plannerTaskId] : null;
  if (!body || !task) return;
  body.innerHTML = renderFocusPlanner(task);
  wireFocusPlanner(body, task);
  updateSubmitLabel();
}

function updateSubmitLabel() {
  const submit = document.getElementById("btn-submit");
  if (submit && draftBlocks) {
    submit.innerText = `▶ Start plan · ${formatMinutes(planTotalSeconds({ blocks: draftBlocks }))}`;
  }
}

/** Planner body HTML for the focus modal. */
export function renderFocusPlanner(task) {
  if (!task) return "";
  if (!draftBlocks) defaultDraft(task.id);
  const tasks = sortedTasks();
  const totalSec = planTotalSeconds({ blocks: draftBlocks });
  const workSec = planWorkSeconds({ blocks: draftBlocks });
  const total = totalSec / 60;

  // Continuous axis on the left: each row is [interactive duration | card].
  // The duration on the axis is the one place to change a block's length:
  // − / + steppers, click to type minutes, drag up/down to scrub, scroll
  // wheel, and arrow keys when focused. The card holds the task select
  // centred, with the ⠿ drag handle and ✕ pinned right.
  const rowsHtml = draftBlocks.map((block, i) => {
    const options = block.break
      ? ""
      : tasks.map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === block.taskId ? "selected" : ""}>${escapeHtml(t.name)}</option>`).join("");
    const mins = Math.round(block.workSec / 60);
    // Vertical line in the duration column linking this block to the one
    // above (not before the first block).
    const link = i > 0 ? `<div class="focus-axis-link" aria-hidden="true"></div>` : "";
    return `
      ${link}
      <div class="focus-row ${block.break ? "is-break" : ""}" data-focus-row="${i}">
        <span class="focus-axis-dur" data-focus-duration="${i}" role="slider" tabindex="0"
          aria-label="Length of block ${i + 1}: ${mins} minutes. Drag up or down, scroll, use arrow keys, or type a number when focused."
          aria-valuemin="5" aria-valuemax="${MAX_MIN}" aria-valuenow="${mins}" aria-valuetext="${formatMinutes(block.workSec)}"
          title="Drag up/down, scroll, or double-click to type minutes">
          <button type="button" class="focus-dur-btn" data-focus-action="shorter" data-block="${i}" tabindex="-1" aria-label="Shorten block ${i + 1} by 5 minutes">−</button>
          <span class="focus-dur-value" data-focus-dur-value="${i}">${formatMinutes(block.workSec)}</span>
          <button type="button" class="focus-dur-btn" data-focus-action="longer" data-block="${i}" tabindex="-1" aria-label="Lengthen block ${i + 1} by 5 minutes">+</button>
        </span>
        <div class="focus-seg ${block.break ? "is-break" : ""}" data-focus-seg="${i}"
          title="${block.break ? "Rest" : escapeHtml(tasksMap()[block.taskId]?.name || block.taskId)} · ${formatMinutes(block.workSec)}">
          ${block.break
            ? `<span class="focus-seg-label">Rest</span>`
            : `<select class="focus-seg-task" data-focus-seg-task="${i}" aria-label="Task for block ${i + 1}">${options}</select>`}
          <span class="focus-seg-tools">
            <span class="focus-seg-handle" data-focus-handle="${i}" role="button" tabindex="0"
              aria-label="Drag to reorder block ${i + 1}" title="Drag to reorder">⠿</span>
            <button type="button" class="btn btn-sm btn-danger" data-focus-action="remove" data-block="${i}" ${draftBlocks.length <= 1 ? "disabled" : ""} aria-label="Remove block ${i + 1}">✕</button>
          </span>
        </div>
      </div>`;
  }).join("");

  const addArea = addOpen
    ? `<div class="focus-add-row">
         <button type="button" class="btn btn-secondary focus-add-btn" data-focus-action="add-work">💼 Work</button>
         <button type="button" class="btn btn-secondary focus-add-btn" data-focus-action="add-rest">☕ Rest</button>
       </div>`
    : `<button type="button" class="btn btn-secondary focus-add-btn focus-add-toggle" data-focus-action="toggle-add" aria-expanded="false">+ Add block</button>`;

  return `
    <div class="focus-planner">
      <p class="focus-planner-hint focus-planner-sub">${formatMinutes(workSec)} work · ${formatMinutes(totalSec)} total</p>
      <div class="focus-timeline" aria-label="Plan blocks. Change a block's length at its duration on the left, drag the handle to reorder.">
        ${rowsHtml}
      </div>
      ${addArea}
      ${busyWarningHtml()}
    </div>`;
}

/**
 * Label for the Focus button of `task` in the detail view. Only the task
 * the active plan is currently running shows its live countdown; every
 * other task (not running, or a different task in the plan) just shows
 * the plain default "Focus".
 */
function focusButtonLabel(task) {
  if (!task || !isActivelyWorking(task)) return "Focus";
  const active = getActiveFocus();
  return active && active.phase !== "break" ? formatRemaining(active.remainingSec) : "Focus";
}

/** Focus button shown beside Start timer in the focused view header. */
export function renderFocusButton(task) {
  if (!task) return "";
  return `<button type="button" class="btn btn-secondary focused-task-focus" data-focus-planner-action="open" title="Plan a timed focus session">${focusButtonLabel(task)}</button>`;
}

/**
 * Live label for the focused view's Focus button (called every tick by
 * updateTasksRender). Updates only the button's text, keeping the element
 * (and its click wiring) intact. The countdown shows only while THIS task
 * is the running plan block; otherwise the plain default "Focus".
 */
export function updateFocusButtonLabel(root = document, taskId = null) {
  const btn = root?.querySelector?.('[data-focus-planner-action="open"]');
  if (!btn) return;
  const id = taskId ?? btn.closest(".focused-task-card")?.dataset?.taskId ?? null;
  const task = id ? tasksMap()[id] : null;
  btn.textContent = focusButtonLabel(task);
}

/** Open the focus planner modal for `task` in the shared dialog. */
export function openFocusPlanner(task) {
  if (!task) return;
  plannerTaskId = task.id;
  draftBlocks = null; // reload defaults/saved plan for this task
  addOpen = false;
  busyStartsCache = null;
  showModal({
    title: "Focus plan",
    titleInfoHtml: FOCUS_INFO_TOOLTIP_HTML,
    bodyHtml: renderFocusPlanner(task),
    submitLabel: `▶ Start plan · ${formatMinutes(planTotalSeconds({ blocks: draftBlocks }))}`,
    onSubmit: () => startPlannedFocus(task.id),
    onOpen: () => {
      document.getElementById("modal")?.classList.add("focus-modal-open");
      const body = document.getElementById("modal-body");
      if (body) wireFocusPlanner(body, task);
      // Hide the generic Cancel — the modal × / backdrop closes it, and the
      // footer is just the full-width Start button.
      const cancel = document.getElementById("modal-cancel");
      if (cancel) cancel.style.display = "none";
      // Warn if a busy agenda block starts before this plan would end.
      loadBusyStarts().then((starts) => {
        if (plannerTaskId !== task.id) return;
        busyStartsCache = starts;
        rerender();
      });
    },
    onClose: () => {
      document.getElementById("modal")?.classList.remove("focus-modal-open");
      plannerTaskId = null;
      app.render.focused?.();
    },
  });
}

async function startPlannedFocus(taskId) {
  const task = tasksMap()[taskId];
  if (!task || !draftBlocks) return;
  clampBlocks();
  const plan = normalizeFocusPlan({ blocks: draftBlocks }, task.id);
  if (!plan) {
    alert("Could not start this plan. Make sure at least one work block has a task.");
    return;
  }
  savePlan(plan);
  closeModal("modal");
  const firstWork = plan.blocks.find((b) => !b.break);
  const first = firstWork ? tasksMap()[firstWork.taskId] : null;
  if (first) {
    // Starting a plan OVERRIDES whatever is running: stop the current
    // session first (commits it), then start the first block under the
    // new plan. Previously a running first task was just stopped and
    // the new plan never started — pressing the button once looked like
    // a dead press; the second press started it as a plain session.
    if (first.running) await stopTask(first);
    await startTask(first, { focusPlan: plan });
  }
  // Follow the plan from the very first block: switch the view to its
  // task (the planner was opened from some task's view, which may differ).
  if (firstWork) await switchFocusedTask(firstWork.taskId);
  else app.render.focused?.();
}

function clampBlocks() {
  // Keep every block ≥ 1 step; shrink from the end while over the total cap.
  for (const b of draftBlocks) b.workSec = Math.max(STEP_SEC, Math.round(b.workSec / STEP_SEC) * STEP_SEC);
  while (totalMin() > MAX_MIN && draftBlocks.length > 1) {
    const last = draftBlocks[draftBlocks.length - 1];
    if (last.workSec > STEP_SEC) last.workSec -= STEP_SEC;
    else draftBlocks.pop();
  }
}

/** Wire the Focus button (opens the modal) inside a container. */
export function wireFocusButton(container, task) {
  if (!container || !task) return;
  container.querySelector('[data-focus-planner-action="open"]')?.addEventListener("click", () => {
    openFocusPlanner(task);
  });
}

/**
 * Wire planner interactions inside the modal body. Call after each render.
 *
 * Delegated on the container (which itself persists across rerenders):
 * the buttons/selects inside are REPLACED on every rerender, and a tick
 * landing between pointerdown and pointerup used to destroy the press
 * target so the click silently never fired ("sometimes buttons don't
 * work — press again"). Delegation makes the press land regardless.
 */
export function wireFocusPlanner(container, task) {
  if (!container || !task) return;
  if (!draftBlocks) defaultDraft(task.id);

  if (!container._focusPlannerWired) {
    container._focusPlannerWired = true;
    container.addEventListener("click", async (e) => {
      const el = e.target.closest?.("[data-focus-action]");
      if (!el) return;
      const action = el.dataset.focusAction;
      const owner = plannerTaskId ? tasksMap()[plannerTaskId] : null;
      if (!owner) return;
      if (action === "toggle-add") {
        addOpen = !addOpen;
      } else if (action === "add-work" || action === "add-rest") {
        addOpen = false;
        if (draftBlocks.length < MAX_BLOCKS) {
          draftBlocks.push(action === "add-rest"
            ? { break: true, workSec: 5 * 60 }
            : { taskId: owner.id, workSec: 25 * 60 });
          clampBlocks();
        }
      } else if (action === "remove") {
        const i = Number(el.dataset.block);
        if (draftBlocks.length > 1 && draftBlocks[i]) draftBlocks.splice(i, 1);
      } else if (action === "shorter" || action === "longer") {
        const i = Number(el.dataset.block);
        if (draftBlocks[i]) {
          const delta = action === "longer" ? STEP_SEC : -STEP_SEC;
          const mins = Math.round(draftBlocks[i].workSec / 60);
          const next = Math.min(MAX_MIN, Math.max(5, mins + delta / 60));
          draftBlocks[i].workSec = next * 60;
          clampBlocks();
        }
      }
      rerender();
    });
    container.addEventListener("change", (e) => {
      const select = e.target.closest?.("[data-focus-seg-task]");
      if (!select) return;
      const i = Number(select.dataset.focusSegTask);
      if (draftBlocks[i] && !draftBlocks[i].break) draftBlocks[i].taskId = e.target.value;
      rerender();
    });
  }

  wireDurationControls(container);
  wireReorderDrag(container);
}


// The duration on the axis is the one place to set a block's length, and
// it's deliberately very interactive: − / + steppers, double-click (or
// typing while focused) to enter minutes directly, drag up/down to scrub
// in 5-minute steps, mouse wheel, and arrow keys. Values clamp to
// 5..MAX_MIN and the plan total is kept under the cap by clampBlocks().
function wireDurationControls(container) {
  const STEP_MIN = STEP_SEC / 60;
  const clampMins = (mins) => Math.min(MAX_MIN, Math.max(5, Math.round(mins / STEP_MIN) * STEP_MIN));

  const setMinutes = (idx, mins, { rerenderAfter = true } = {}) => {
    if (!draftBlocks?.[idx] || !Number.isFinite(mins)) return;
    draftBlocks[idx].workSec = clampMins(mins) * 60;
    clampBlocks();
    if (rerenderAfter) rerender();
  };

  // Live label update during a scrub drag (no full re-render, which would
  // drop the captured pointer): just this block's duration + the totals.
  const paintDuration = (idx) => {
    const value = container.querySelector(`[data-focus-dur-value="${idx}"]`);
    if (value && draftBlocks[idx]) value.textContent = formatMinutes(draftBlocks[idx].workSec);
    const dur = container.querySelector(`[data-focus-duration="${idx}"]`);
    if (dur && draftBlocks[idx]) {
      const mins = Math.round(draftBlocks[idx].workSec / 60);
      dur.setAttribute("aria-valuenow", String(mins));
      dur.setAttribute("aria-valuetext", formatMinutes(draftBlocks[idx].workSec));
    }
    const hint = container.querySelector(".focus-planner-hint");
    if (hint) {
      hint.textContent = `${formatMinutes(planWorkSeconds({ blocks: draftBlocks }))} work · ${formatMinutes(planTotalSeconds({ blocks: draftBlocks }))} total`;
    }
    updateSubmitLabel();
  };

  container.querySelectorAll("[data-focus-duration]").forEach((dur) => {
    const idx = Number(dur.dataset.focusDuration);

    // Drag up/down to scrub the length (starts on the value/buttons area,
    // not on the − / + buttons themselves, which handle their own clicks).
    dur.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest(".focus-dur-btn")) return;
      e.preventDefault();
      dur.setPointerCapture?.(e.pointerId);
      dur.classList.add("is-scrubbing");
      const startY = e.clientY;
      const startMins = Math.round((draftBlocks[idx]?.workSec || 0) / 60);
      const move = (ev) => {
        // ~40px of vertical drag per 5-minute step.
        const steps = Math.round((startY - ev.clientY) / 40);
        if (!draftBlocks[idx]) return;
        draftBlocks[idx].workSec = clampMins(startMins + steps * STEP_MIN) * 60;
        clampBlocks();
        paintDuration(idx);
      };
      const up = () => {
        dur.removeEventListener("pointermove", move);
        dur.removeEventListener("pointerup", up);
        dur.removeEventListener("pointercancel", up);
        dur.classList.remove("is-scrubbing");
        rerender();
      };
      dur.addEventListener("pointermove", move);
      dur.addEventListener("pointerup", up);
      dur.addEventListener("pointercancel", up);
    });

    // Scroll wheel over the duration nudges it.
    dur.addEventListener("wheel", (e) => {
      e.preventDefault();
      const cur = Math.round((draftBlocks[idx]?.workSec || 0) / 60);
      setMinutes(idx, cur + (e.deltaY < 0 ? STEP_MIN : -STEP_MIN));
    }, { passive: false });

    // Arrow keys while focused; typing digits edits the value directly.
    dur.addEventListener("keydown", (e) => {
      const cur = Math.round((draftBlocks[idx]?.workSec || 0) / 60);
      if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); setMinutes(idx, cur + STEP_MIN); }
      else if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); setMinutes(idx, cur - STEP_MIN); }
      else if (e.key === "PageUp") { e.preventDefault(); setMinutes(idx, cur + STEP_MIN * 3); }
      else if (e.key === "PageDown") { e.preventDefault(); setMinutes(idx, cur - STEP_MIN * 3); }
      else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        const typed = `${dur.dataset.typed || ""}${e.key}`.slice(-3);
        dur.dataset.typed = typed;
        setMinutes(idx, Number(typed), { rerenderAfter: false });
        paintDuration(idx);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openDurationEditor(container, idx, dur);
      }
    });
    dur.addEventListener("keyup", (e) => {
      if (/^[0-9]$/.test(e.key)) delete dur.dataset.typed;
    });

    // Double-click the value to type exact minutes.
    dur.addEventListener("dblclick", (e) => {
      if (e.target.closest(".focus-dur-btn")) return;
      openDurationEditor(container, idx, dur);
    });
  });
}

// Swap a duration label for a minutes input (commit on Enter/blur, cancel
// on Escape), then re-render. Single source of truth stays the axis label.
function openDurationEditor(container, idx, durEl) {
  if (!draftBlocks?.[idx] || durEl.querySelector(".focus-dur-input")) return;
  const valueEl = durEl.querySelector(`[data-focus-dur-value="${idx}"]`);
  if (!valueEl) return;
  const input = document.createElement("input");
  input.type = "number";
  input.className = "focus-dur-input";
  input.min = "5";
  input.max = String(MAX_MIN);
  input.step = "5";
  input.value = String(Math.round(draftBlocks[idx].workSec / 60));
  input.setAttribute("aria-label", `Minutes for block ${idx + 1}`);
  valueEl.parentNode?.insertBefore(input, valueEl);
  valueEl.remove();
  input.focus();
  input.select?.();

  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) {
      const mins = Number(input.value);
      if (Number.isFinite(mins)) draftBlocks[idx].workSec = Math.min(MAX_MIN, Math.max(5, Math.round(mins / 5) * 5)) * 60;
      clampBlocks();
    }
    rerender();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    e.stopPropagation();
  });
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("click", (e) => e.stopPropagation());
}

// Drag-and-drop reordering via the ⠿ handle (pointer-based, so we control
// the feedback): the dragged card dims and follows nothing — instead one
// insertion line shows exactly where the block will land. No native drag
// image, no competing drop lines.
function wireReorderDrag(container) {
  const timeline = container.querySelector(".focus-timeline");
  if (!timeline) return;

  // The single insertion line, positioned between rows while dragging.
  let dropLine = timeline.querySelector(".focus-drop-line");
  if (!dropLine) {
    dropLine = document.createElement("div");
    dropLine.className = "focus-drop-line";
    dropLine.setAttribute("aria-hidden", "true");
    timeline.appendChild(dropLine);
  }

  const rows = () => [...container.querySelectorAll("[data-focus-row]")];
  const clearIndicators = () => {
    container.querySelectorAll(".focus-row.is-dragging")
      .forEach((r) => r.classList.remove("is-dragging"));
    dropLine.style.display = "none";
  };

  // Insert index for a pointer Y: which gap between rows it falls in.
  const insertIndexAt = (clientY) => {
    const list = rows();
    for (let i = 0; i < list.length; i += 1) {
      const rect = list[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return list.length;
  };

  const placeLine = (insertIdx) => {
    const list = rows();
    const tlRect = timeline.getBoundingClientRect();
    let top;
    if (insertIdx <= 0) {
      top = list[0].getBoundingClientRect().top - tlRect.top;
    } else if (insertIdx >= list.length) {
      const last = list[list.length - 1].getBoundingClientRect();
      top = last.bottom - tlRect.top;
    } else {
      const prev = list[insertIdx - 1].getBoundingClientRect();
      const next = list[insertIdx].getBoundingClientRect();
      top = (prev.bottom + next.top) / 2 - tlRect.top;
    }
    dropLine.style.top = `${top}px`;
    dropLine.style.display = "block";
  };

  container.querySelectorAll("[data-focus-handle]").forEach((handle) => {
    const idx = Number(handle.dataset.focusHandle);
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.setPointerCapture?.(e.pointerId);
      const dragRow = container.querySelector(`[data-focus-row="${idx}"]`);
      dragRow?.classList.add("is-dragging");
      let insertIdx = idx;

      const move = (ev) => {
        insertIdx = insertIndexAt(ev.clientY);
        placeLine(insertIdx);
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        const from = idx;
        let to = insertIdx;
        if (from < to) to -= 1;
        clearIndicators();
        if (to !== from) {
          const [moved] = draftBlocks.splice(from, 1);
          draftBlocks.splice(Math.max(0, Math.min(to, draftBlocks.length)), 0, moved);
        }
        rerender();
      };
      move(e);
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  });
}

// ---------------------------------------------------------------- countdown bar

let barEl = null;
// Whether the floating bar is expanded to show the block list. Module-level
// so the per-tick re-render keeps the user's choice.
let barExpanded = false;

function ensureBar() {
  if (barEl) return barEl;
  barEl = document.createElement("div");
  barEl.id = "focus-bar";
  barEl.className = "focus-bar";
  barEl.style.display = "none";
  document.body.appendChild(barEl);
  return barEl;
}

export function renderFocusBar() {
  const bar = ensureBar();
  const focus = getActiveFocus();
  if (!focus) {
    barExpanded = false;
    bar.style.display = "none";
    bar.innerHTML = "";
    return;
  }
  bar.style.display = "";
  const isBreak = focus.phase === "break";

  // The bar's main row IS the current block's card (same mini planner
  // look as in the expanded stack), with Skip/Stop right beside it.
  // Collapsed shows just that; expanded adds the other blocks as their
  // own floating cards — past above (greyed), upcoming below — with the
  // vertical link in the duration column. The current block is never
  // rendered twice.
  const chevronSvg = `<svg class="focus-bar-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7"/></svg>`;
  const blockCard = (block, i, lead = "") => {
    const state = i < focus.idx ? "is-done" : i === focus.idx ? "is-current" : "is-next";
    const name = block.break ? "Rest" : block.taskName;
    const dur = i === focus.idx ? formatRemaining(focus.remainingSec) : formatMinutes(block.workSec);
    return `<div class="focus-bar-cardblock ${state} ${block.break ? "is-break" : ""}">
      ${lead}<span class="focus-bar-dur">${dur}</span>
      <span class="focus-bar-card">${escapeHtml(name)}</span>
    </div>`;
  };
  const linkHtml = `<div class="focus-bar-link" aria-hidden="true"></div>`;
  const pastHtml = focus.blocks.slice(0, focus.idx).map((block, i) => `${blockCard(block, i)}${linkHtml}`).join("");
  const futureHtml = focus.blocks.slice(focus.idx + 1).map((block, i) => `${linkHtml}${blockCard(block, focus.idx + 1 + i)}`).join("");

  bar.innerHTML = `
    <div class="focus-bar-past" ${barExpanded ? "" : "hidden"}>${pastHtml}</div>
    <div class="focus-bar-row">
      ${blockCard(focus.blocks[focus.idx], focus.idx, chevronSvg)}
      <span class="focus-bar-actions">
        <button type="button" class="btn btn-sm btn-secondary focus-bar-skip" data-focus-action="skip-break" title="${isBreak ? "Skip the rest block" : "End this block early — the rest still happens"}" aria-label="Skip to next block">Skip<svg class="focus-bar-skip-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M6 5l8 7-8 7z"/><rect x="16" y="5" width="3" height="14" rx="1"/></svg></button>
        <button type="button" class="btn btn-sm btn-primary" data-focus-action="stop" title="Stop the whole plan now">Stop</button>
      </span>
    </div>
    <div class="focus-bar-future" ${barExpanded ? "" : "hidden"}>${futureHtml}</div>`;
  bar.classList.toggle("is-expanded", barExpanded);
  bar.setAttribute("aria-expanded", String(barExpanded));
  bar.title = barExpanded ? "Click to collapse" : "Click to show all blocks";

  // Click anywhere on the bar (except the Skip/Stop buttons) toggles the
  // expanded block cards.
  bar.onclick = (e) => {
    if (e.target.closest("button")) return;
    barExpanded = !barExpanded;
    renderFocusBar();
  };
  bar.querySelector('[data-focus-action="stop"]')?.addEventListener("click", async () => {
    const task = tasksMap()[focus.taskId];
    if (task) await stopTask(task);
  });
  bar.querySelector('[data-focus-action="skip-break"]')?.addEventListener("click", async () => {
    // "Skip" ends the current block/rest now and jumps to the next work
    // block; "Stop" above cancels the whole plan.
    if (isBreak) await skipFocusBreak();
    else await skipFocusBlock();
  });
}

export function initFocusBar() {
  ensureBar();
  app.render.updateFocusBar = renderFocusBar;
  // Follow the plan: when a work block starts, open that task's focused
  // view; when a rest block starts, close the view only if it is still
  // showing the previous block's task (never yank away a view the user
  // opened themselves for something else).
  onFocusBlockChange(({ taskId, phase, prevTaskId }) => {
    if (phase === "break") {
      if (prevTaskId && app.focusedTaskId === prevTaskId) void closeFocusedTask();
      return;
    }
    // Switch (not just open): the view may still be showing the task the
    // planner was opened from, or the previous block's task.
    if (taskId) void switchFocusedTask(taskId);
  });
}
