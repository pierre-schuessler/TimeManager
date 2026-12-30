// Focused task view: full-screen dialog for one task (name, progress,
// timer controls, subtask list). Ported from v1 including the fly/glass
// transition (card -> dialog), which shares the progress-morph engine.

import { app, tasksMap } from "./context.js";
import { escapeHtml } from "../core/tasks.js";
import { getLocalYYYYMMDD } from "../core/dates.js";
import { toggleTask, snapSession, isActivelyWorking } from "../timer.js";
import { renderFocusButton, wireFocusButton } from "./focus.js";
import { ease, attachProgressHover, flyProgress } from "../progress-morph.js";
import {
  renderTaskProgressList,
  updateTasksRender,
  findMainTaskCard,
  openEditTask,
  createNewSubtask,
  openEditSubtaskModal,
  toggleSubtask,
  markStudied,
  attachSubtaskDeadlineTooltips,
} from "./tasks.js";

let focusedTaskClosing = false;
let focusedViewAnimating = false;
let focusedViewAnimationVersion = 0;
let focusedCardResizeObserver = null;
// The list card hidden while its detail view is open. Tracked by element
// (not re-looked-up by the current focusedTaskId) so that SWITCHING the
// view to another task — plan start / block boundary — restores the
// previous task's card instead of leaving it invisible forever.
let hiddenSourceCard = null;

function restoreHiddenSourceCard() {
  if (!hiddenSourceCard) return;
  hiddenSourceCard.style.visibility = "";
  hiddenSourceCard = null;
}

function renderFocusedSubtasks(task) {
  const subtasks = Object.values(task.subtasks || {}).sort((a, b) => {
    if (!a.deadline && b.deadline) return 1;
    if (a.deadline && !b.deadline) return -1;
    if (!a.deadline || !b.deadline) return String(a.name).localeCompare(String(b.name));
    return new Date(a.deadline) - new Date(b.deadline);
  });

  return subtasks.map((subtask) => {
    const description = typeof subtask.description === "string" ? subtask.description : "";
    const textStyle = subtask.done ? "text-decoration: line-through; opacity: 0.6;" : "";
    let dateHtml = "";
    let studyHtml = "";

    if (subtask.deadline) {
      const deadlineDate = new Date(subtask.deadline);
      const formattedDate = deadlineDate.toLocaleDateString("en-GB");
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffDays = Math.round((deadlineDate.getTime() - today.getTime()) / 86400000);
      let relativeTime;
      if (diffDays === 0) relativeTime = "today";
      else if (diffDays === 1) relativeTime = "1 day left";
      else if (diffDays === -1) relativeTime = "1 day ago";
      else if (diffDays > 0) relativeTime = `${diffDays} days left`;
      else relativeTime = `${Math.abs(diffDays)} days ago`;
      let hue = Math.max(0, 120 * (1 - Math.pow(1 / 3, diffDays / 7)));
      if (subtask.done && subtask.cycle) hue = 120;
      dateHtml = `<span class="subtask-deadline-tag" data-task-id="${escapeHtml(task.id)}" data-subtask-id="${escapeHtml(subtask.id)}" style="font-size: 0.8em; background-color: hsl(${hue}, 100%, 90%); color: hsl(${hue}, 100%, 30%); padding: 2px 6px; border-radius: 6px;">${subtask.cycle ? "⟳ " : ""}(${formattedDate}, ${relativeTime})</span>`;

      if (subtask.study && subtask.studyDays && !subtask.done) {
        const todayStr = getLocalYYYYMMDD(today);
        const nextStudy = subtask.studyDays.find((studyDay) => !studyDay.completed);
        if (nextStudy) {
          const isToday = nextStudy.date === todayStr;
          const displayDate = isToday ? "Today" : new Date(nextStudy.date).toLocaleDateString("en-GB");
          const isReady = nextStudy.date <= todayStr;
          studyHtml = `
            <span style="font-size: 0.8em; background-color: #e3f2fd; color: #1565c0; padding: 2px 6px; border-radius: 6px; margin-left: 5px; display: inline-flex; align-items: center; gap: 4px;">
              Study: ${displayDate}
              ${isReady ? `<button type="button" class="btn-study-done" data-study-task-id="${escapeHtml(task.id)}" data-study-subtask-id="${escapeHtml(subtask.id)}" data-study-date="${escapeHtml(nextStudy.date)}" style="background: #1976d2; color: white; border: none; border-radius: 4px; padding: 1px 5px; font-size: 0.9em; cursor: pointer;">✓</button>` : ""}
            </span>`;
        }
      }
    }

    const classname = subtask.done
      ? subtask.cycle ? "task subtask-row cycle-subtask-done" : "task subtask-row subtask-done"
      : "task subtask-row";

    return `
      <div class="focused-subtask-entry">
        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px;" class="${classname} focused-subtask-row">
          <input type="checkbox" class="subtask-checkbox" data-subtask-id="${escapeHtml(subtask.id)}" ${subtask.done ? "checked" : ""}>
          <span class="subtask-main">
            <span class="subtask-name-row">
              <span style="font-weight: 500; ${textStyle}">${escapeHtml(subtask.name)}</span>
              ${description.trim() ? `<span class="subtask-description-indicator" role="img" aria-label="Description available">...</span>` : ""}
            </span>
            ${description.trim() ? `<span class="subtask-description"><span class="subtask-description-content">${escapeHtml(description)}</span></span>` : ""}
          </span>
          <div style="display: flex; align-items: center; gap: 6px; margin-left: auto;">
            ${studyHtml}
            ${dateHtml}
            <button type="button" class="focused-subtask-gear" data-subtask-id="${escapeHtml(subtask.id)}" aria-label="Edit subtask">⚙</button>
          </div>
        </div>
      </div>`;
  }).join("");
}

function ensureFocusedTaskElements(focusedRoot) {
  const directChild = (className) => [...focusedRoot.children]
    .find((element) => element.classList.contains(className)) || null;
  let backdrop = directChild("focused-backdrop");
  let glass = directChild("focused-glass");
  let card = directChild("focused-task-card");

  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.className = "focused-backdrop";
    backdrop.addEventListener("click", () => closeFocusedTask());
    focusedRoot.prepend(backdrop);
  }
  if (!glass) {
    glass = document.createElement("div");
    glass.className = "focused-glass";
    glass.setAttribute("aria-hidden", "true");
  }
  if (backdrop.nextElementSibling !== glass) focusedRoot.insertBefore(glass, backdrop.nextElementSibling);

  if (!card) {
    card = document.createElement("div");
    card.className = "task focused-task-card";
  }
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  if (glass.nextElementSibling !== card) focusedRoot.insertBefore(card, glass.nextElementSibling);

  let content = [...card.children].find((element) => element.classList.contains("focused-task-content"));
  if (!content) {
    content = document.createElement("div");
    content.className = "focused-task-content";
    card.appendChild(content);
  }
  glass.setAttribute("aria-hidden", "true");
  return { backdrop, glass, card, content };
}

function syncGlass() {
  if (focusedViewAnimating) return;
  const focusedRoot = document.getElementById("focused-task-root");
  const card = focusedRoot && [...focusedRoot.children]
    .find((element) => element.classList.contains("focused-task-card"));
  const glass = focusedRoot && [...focusedRoot.children]
    .find((element) => element.classList.contains("focused-glass"));
  if (!focusedRoot?.classList.contains("active") || !card || !glass) return;

  const rect = card.getBoundingClientRect();
  glass.style.left = `${rect.left}px`;
  glass.style.top = `${rect.top}px`;
  glass.style.width = `${rect.width}px`;
  glass.style.height = `${rect.height}px`;
}

function observeFocusedCard(card) {
  if (typeof ResizeObserver !== "function") return;
  if (!focusedCardResizeObserver) focusedCardResizeObserver = new ResizeObserver(syncGlass);
  focusedCardResizeObserver.disconnect();
  focusedCardResizeObserver.observe(card);
}

function setPageInert(on) {
  document.querySelectorAll("body > header, body > main").forEach((element) => { element.inert = on; });
}

export function renderFocusedTask({ preserveScroll = true } = {}) {
  // A close/open flight is running: rebuilding the content now would
  // replace the very elements the animation measured and is flying, so
  // the morph lands on garbage. Skip the rebuild — the flight's own
  // completion path re-renders (close) or stopTask/updateTasksRender
  // refresh the live bits (open) once it settles.
  if (focusedViewAnimating || focusedTaskClosing) return;
  const focusedRoot = document.getElementById("focused-task-root");
  const task = app.focusedTaskId ? tasksMap()[app.focusedTaskId] : null;
  if (!focusedRoot || !task) return;
  const { card, content } = ensureFocusedTaskElements(focusedRoot);
  const scrollTop = preserveScroll ? card.scrollTop : 0;

  card.classList.toggle("active", isActivelyWorking(task));
  card.dataset.taskId = task.id;
  content.innerHTML = `
    <div class="focused-task-header">
      <button type="button" class="focused-task-back" data-task-action="back" aria-label="Close">✕</button>
      <h2 class="focused-task-name">${escapeHtml(task.name)}</h2>
      <div class="focused-task-actions">
        <button type="button" class="btn btn-primary focused-task-timer" data-task-action="timer">${task.running ? "Stop timer" : "Start timer"}</button>
        ${renderFocusButton(task)}
        ${task.isHabit ? `<button type="button" class="btn btn-secondary btn-snap" data-task-action="snap">+1</button>` : ""}
        <button type="button" class="focused-task-gear" data-task-action="edit" aria-label="Edit task">⚙</button>
      </div>
    </div>
    <div class="task-title-row focused-task-progress-shell">
      ${renderTaskProgressList(task, false, true)}
    </div>
    <div class="subtask-area focused-task-subtasks" style="margin: 15px 0;">
      <div class="task focused-new-subtask" data-task-action="new-subtask" style="text-align: center; cursor: pointer; padding: 5px; font-size: 0.9em;">+ New subtask</div>
      ${renderFocusedSubtasks(task)}
    </div>`;

  focusedRoot.classList.add("active");
  document.body.classList.add("focused-task-open");
  attachProgressHover(focusedRoot, ".task-progress-list", ".task-title-row");
  attachSubtaskDeadlineTooltips();
  observeFocusedCard(card);
  card.scrollTop = scrollTop;
  syncGlass();
  // Restore the PREVIOUS source card first: switching the view to a new
  // task (plan start / block boundary) must not leave the old task's
  // list card permanently hidden.
  restoreHiddenSourceCard();
  const source = findMainTaskCard(task.id);
  if (source) {
    source.style.visibility = "hidden";
    hiddenSourceCard = source;
  }
  setPageInert(true);
  wireFocusedContent(content, task.id);
}

function wireFocusedContent(content, taskId) {
  content.querySelector('[data-task-action="back"]')?.addEventListener("click", () => closeFocusedTask());
  content.querySelector('[data-task-action="timer"]')?.addEventListener("click", async () => {
    await toggleTask(taskId);
    renderFocusedTask();
  });
  wireFocusButton(content, tasksMap()[taskId]);
  content.querySelector('[data-task-action="snap"]')?.addEventListener("click", async () => {
    await snapSession(taskId);
    renderFocusedTask();
  });
  content.querySelector('[data-task-action="edit"]')?.addEventListener("click", async () => {
    await openEditTask(taskId, false);
  });
  content.querySelector('[data-task-action="new-subtask"]')?.addEventListener("click", async () => {
    await createNewSubtask(taskId);
  });
  content.querySelectorAll(".subtask-checkbox").forEach((box) => {
    box.addEventListener("change", async () => {
      await toggleSubtask(taskId, box.dataset.subtaskId);
    });
  });
  content.querySelectorAll(".focused-subtask-gear").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await openEditSubtaskModal(btn.dataset.subtaskId, false, taskId);
    });
  });
  content.querySelectorAll(".btn-study-done").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await markStudied(btn.dataset.studyTaskId, btn.dataset.studySubtaskId, btn.dataset.studyDate);
    });
  });
}

function cancelFocusedViewAnimations(root) {
  [root, ...root.querySelectorAll("*")].forEach((element) => {
    element.getAnimations?.().forEach((animation) => animation.cancel());
  });
  root.querySelectorAll(".task-progress-bar").forEach((bar) => bar._flyDone?.());
}

function animateFocusedView(card, opening) {
  const root = document.getElementById("focused-task-root");
  const view = root?.querySelector(".focused-task-card");
  if (!card?.isConnected || !view) {
    syncGlass();
    return Promise.resolve();
  }

  const reduceQuery = "(prefers-reduced-motion: reduce)";
  const prefersReduced = typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia(reduceQuery).matches
    : matchMedia(reduceQuery).matches;
  const time = prefersReduced ? 0 : 600;
  const easing = `linear(${Array.from({ length: 21 }, (_, index) => ease(index / 20)).join(",")})`;
  const options = {
    duration: time,
    easing,
    fill: opening ? "backwards" : "both",
  };
  const running = [];
  const play = (element, onCard, full, animationOptions = options) => running.push(
    element.animate(opening ? [onCard, full] : [full, onCard], animationOptions).finished.catch(() => {})
  );

  const animationVersion = ++focusedViewAnimationVersion;
  focusedViewAnimating = true;
  if (!opening) {
    cancelFocusedViewAnimations(root);
    // The green "running" highlight comes OFF at the START of the close
    // flight, not the end: while closing, the glass tint (:has(.active))
    // would otherwise stay green for the whole morph and then snap to
    // white at the end, and the list card it flies back to flashes green
    // too. Removing it now lets the glass fade to its neutral tint as
    // the flight begins.
    view.classList.remove("active");
  }

  const content = view.querySelector(".focused-task-content");
  const scrollTop = view.scrollTop;
  view.classList.add("is-flying");
  content.style.position = "relative";
  content.style.top = `${-scrollTop}px`;

  const cardRect = card.getBoundingClientRect();
  const dialogRect = view.getBoundingClientRect();
  const glass = root.querySelector(".focused-glass");
  const backdrop = root.querySelector(".focused-backdrop");
  view.querySelectorAll(".focused-subtask-entry").forEach((row) => {
    const rect = row.getBoundingClientRect();
    row.style.clipPath = `inset(${Math.max(0, dialogRect.top - rect.top)}px 0 ${Math.max(0, rect.bottom - dialogRect.bottom)}px 0)`;
  });
  if (glass) {
    play(glass,
      {
        left: `${cardRect.left}px`,
        top: `${cardRect.top}px`,
        width: `${cardRect.width}px`,
        height: `${cardRect.height}px`,
        borderRadius: "12px",
      },
      {
        left: `${dialogRect.left}px`,
        top: `${dialogRect.top}px`,
        width: `${dialogRect.width}px`,
        height: `${dialogRect.height}px`,
        borderRadius: "26px",
      });
  }
  if (backdrop) play(backdrop, { opacity: 0 }, { opacity: 1 });

  [
    [".focused-task-name", ".task-title"],
    [".focused-task-gear", ".edit-icon"],
    [".btn-snap", ".btn-snap"],
    [".focused-task-back", ".open-task-button"],
    [".focused-new-subtask", ".subtask-area > .task"],
  ].forEach(([viewSelector, cardSelector]) => {
    const element = view.querySelector(viewSelector);
    const source = card.querySelector(cardSelector);
    if (!element || !source) return;
    const sourceRect = source.getBoundingClientRect();
    const viewRect = element.getBoundingClientRect();
    const isName = viewSelector === ".focused-task-name";
    const isAdd = viewSelector === ".focused-new-subtask";
    const back = viewSelector === ".focused-task-back";
    const scaleY = viewRect.height > 0 ? sourceRect.height / viewRect.height : 1;
    const scaleX = isName ? scaleY : isAdd ? 1 : viewRect.width > 0 ? sourceRect.width / viewRect.width : 1;
    const x = sourceRect.left - viewRect.left + (back ? sourceRect.width : 0);
    const y = sourceRect.top - viewRect.top + (back ? sourceRect.height : 0);
    const transform = `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY})${back ? " rotate(180deg)" : ""}`;
    play(element,
      { transformOrigin: "0 0", transform, ...(isAdd && { width: `${sourceRect.width}px` }) },
      { transformOrigin: "0 0", transform: "none", ...(isAdd && { width: `${viewRect.width}px` }) }
    );
  });

  const group = view.querySelector(".task-progress-list");
  const cardGroup = card.querySelector(".task-progress-list");
  const cardOpen = !!cardGroup && (cardGroup.matches(".hover-expanded") || !!cardGroup.querySelector(".expanded"));
  if (group && cardGroup) {
    if (cardOpen) {
      const cardRows = new Map([...cardGroup.querySelectorAll(".task-progress-row")]
        .map((row) => [row.dataset.scaleId, row]));
      group.querySelectorAll(".task-progress-row").forEach((row) => {
        const sourceRow = cardRows.get(row.dataset.scaleId);
        if (!sourceRow) return;
        [".task-progress-title", ".task-progress-summary", ".task-progress-details"].forEach((selector) => {
          const element = row.querySelector(selector);
          const source = sourceRow.querySelector(selector);
          if (!element || !source) return;
          const sourceRect = source.getBoundingClientRect();
          const viewRect = element.getBoundingClientRect();
          const scaleX = viewRect.width > 0 ? sourceRect.width / viewRect.width : 1;
          const scaleY = viewRect.height > 0 ? sourceRect.height / viewRect.height : 1;
          play(element,
            {
              transformOrigin: "0 0",
              transform: `translate(${sourceRect.left - viewRect.left}px, ${sourceRect.top - viewRect.top}px) scale(${scaleX}, ${scaleY})`,
            },
            { transformOrigin: "0 0", transform: "none" }
          );
        });
      });
    }

    // The rows' own background/border paint is not part of the morph: it
    // sits at the destination for the whole flight and pops in instantly.
    // Cross-fade just the paint (background + border colour) across the
    // flight, and on close also translate the row toward its card row so
    // the paint travels while fading instead of lingering in place.
    // Never the row opacity (would dim the morphing stroke) and never a
    // scale/transform on the list (would double-apply flyProgress's
    // ring↔bar geometry). Card-closed only: when the card is expanded its
    // rows already fly element-by-element.
    if (!cardOpen && group.isConnected && typeof getComputedStyle === "function") {
      const cardRowsById = new Map([...cardGroup.querySelectorAll(".task-progress-row")]
        .map((r) => [r.dataset.scaleId, r.getBoundingClientRect()]));
      group.querySelectorAll(".task-progress-row").forEach((row) => {
        const cs = getComputedStyle(row);
        const bg = cs.backgroundColor, bc = cs.borderTopColor;
        const hiddenPaint = { backgroundColor: "rgba(0, 0, 0, 0)", borderTopColor: "rgba(0, 0, 0, 0)", borderRightColor: "rgba(0, 0, 0, 0)", borderBottomColor: "rgba(0, 0, 0, 0)", borderLeftColor: "rgba(0, 0, 0, 0)" };
        const visiblePaint = { backgroundColor: bg, borderTopColor: bc, borderRightColor: bc, borderBottomColor: bc, borderLeftColor: bc };
        const endTransform = opening
          ? { transform: "none" }
          : (() => {
              const src = cardRowsById.get(row.dataset.scaleId);
              if (!src) return { transform: "none" };
              const vr = row.getBoundingClientRect();
              return { transform: `translate(${Math.round(src.left - vr.left)}px, ${Math.round(src.top - vr.top)}px)` };
            })();
        const startPaint = opening ? hiddenPaint : visiblePaint;
        const endPaint = opening ? visiblePaint : hiddenPaint;
        row.animate(
          opening
            ? [{ ...startPaint, transform: "none" }, { ...endPaint, transform: "none" }]
            : [{ ...startPaint, transformOrigin: "0 0", transform: "none" }, { ...endPaint, transformOrigin: "0 0", ...endTransform }],
          { duration: time, easing, fill: opening ? "backwards" : "both" });
      });
    }
    const base = view.getBoundingClientRect();
    const boxes = new Map([...cardGroup.querySelectorAll(".task-progress-row")].flatMap((row) => {
      const bar = row.querySelector(".task-progress-bar");
      if (!bar) return [];
      const rect = bar.getBoundingClientRect();
      return [[row.dataset.scaleId, {
        x: rect.left - base.left,
        y: rect.top - base.top,
        w: rect.width,
        h: rect.height,
      }]];
    }));
    running.push(flyProgress(group, boxes, cardOpen, opening, time));
  }

  // Pieces that fade instead of flying (timer, subtask rows, progress-row
  // paint) must still *travel* with the card on close: ride the same
  // card→dialog FLIP delta as the flying elements, fading out over the
  // first 220ms, instead of sitting at the destination until the end.
  const flightDeltas = [];
  const addDelta = (element, sourceRect) => {
    if (!element || !sourceRect) return;
    const viewRect = element.getBoundingClientRect();
    flightDeltas.push([element,
      sourceRect.left - viewRect.left, sourceRect.top - viewRect.top,
      viewRect.width > 0 ? sourceRect.width / viewRect.width : 1,
      viewRect.height > 0 ? sourceRect.height / viewRect.height : 1]);
  };
  // Fallback travel target: where the element would land if it simply rode
  // the dialog→card flight (same relative spot inside the card that it had
  // inside the dialog). Used when the card has no counterpart element —
  // the list card renders no subtask rows and no timer button, only the
  // "+ New subtask" placeholder.
  const cardRideRect = (element) => {
    const r = element.getBoundingClientRect();
    const sx = dialogRect.width > 0 ? cardRect.width / dialogRect.width : 1;
    const sy = dialogRect.height > 0 ? cardRect.height / dialogRect.height : 1;
    return {
      left: cardRect.left + (r.left - dialogRect.left) * sx,
      top: cardRect.top + (r.top - dialogRect.top) * sy,
      width: r.width * sx,
      height: r.height * sy,
    };
  };
  const timerEl = view.querySelector(".focused-task-timer");
  if (timerEl) {
    addDelta(timerEl,
      card.querySelector(".timer")?.getBoundingClientRect() || cardRideRect(timerEl));
  }
  // The Focus/plan button beside the timer has no counterpart on the list
  // card either (cards carry no focus button), so it rides the card like
  // the timer button does instead of popping in place.
  const focusBtnEl = view.querySelector(".focused-task-focus");
  if (focusBtnEl) addDelta(focusBtnEl, cardRideRect(focusBtnEl));
  // (progress rows travel via their paint animation above — a transform
  // there must stay translate-only so flyProgress's stroke math is safe)
  view.querySelectorAll(".focused-subtask-entry").forEach((entry) => {
    // Match by subtask id, not index: the dialog sorts by deadline while
    // the card keeps its own order (and index 0 there is "+ New subtask").
    // When the card has no subtask row (the normal case), ride the card.
    const sid = entry.querySelector(".subtask-checkbox")?.dataset.subtaskId;
    const cardEntry = sid
      ? card.querySelector(`.subtask-area > .task .subtask-checkbox[data-subtask-id="${String(sid).replace(/["\\]/g, "\\$&")}"]`)?.closest(".task")
      : null;
    addDelta(entry, cardEntry?.getBoundingClientRect() || cardRideRect(entry));
  });
  const entries = [...view.querySelectorAll(".focused-subtask-entry")];
  const arriving = [view.querySelector(".focused-task-timer"), view.querySelector(".focused-task-focus"), ...entries].filter(Boolean);
  const revealDuration = time ? Math.min(time, 220) : 0;
  arriving.forEach((element) => {
    const rowIndex = element.matches(".focused-subtask-entry") ? entries.indexOf(element) : 0;
    const delay = opening ? time + rowIndex * 45 : 0;
    const delta = flightDeltas.find(([el]) => el === element);
    const isEntry = element.matches(".focused-subtask-entry");
    const baseHidden = isEntry ? { opacity: 0, transform: "translateY(8px)" } : { opacity: 0 };
    const baseVisible = isEntry ? { opacity: 1, transform: "translateY(0)" } : { opacity: 1 };
    // On close the piece starts at its dialog spot and travels toward the
    // source card while fading. The transform runs the *full* flight
    // duration (same easing as the glass) so it doesn't rush ahead; the
    // opacity fade still completes in the first 220ms.
    if (!opening && delta) {
      const travel = `translate(${delta[1]}px, ${delta[2]}px) scale(${delta[3]}, ${delta[4]})`;
      element.animate(
        [{ opacity: 1, transform: "none", transformOrigin: "0 0" },
         { opacity: 1, transform: travel, transformOrigin: "0 0" }],
        { duration: time, easing, fill: "both" });
      element.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: revealDuration, easing, fill: "both" });
      return;
    }
    play(element, baseHidden, baseVisible, {
      ...options,
      duration: revealDuration,
      delay,
      fill: opening ? "backwards" : "both",
    });
  });

  return Promise.all(running).finally(() => {
    if (focusedViewAnimationVersion === animationVersion) {
      focusedViewAnimating = false;
      view.classList.remove("is-flying");
      content.style.position = content.style.top = "";
      view.querySelectorAll(".focused-subtask-entry").forEach((row) => { row.style.clipPath = ""; });
      syncGlass();
    }
  });
}

export async function openFocusedTask(taskId) {
  const card = findMainTaskCard(taskId);
  if (!tasksMap()[taskId] || document.querySelector("main")?.classList.contains("give-up-locked")) return false;
  if (focusedTaskClosing) return false;
  if (app.focusedTaskId) return app.focusedTaskId === taskId;

  app.focusedTaskId = taskId;
  renderFocusedTask({ preserveScroll: false });
  const root = document.getElementById("focused-task-root");
  root?.querySelector(".focused-task-back")?.focus({ preventScroll: true });
  if (card) await animateFocusedView(card, true);
  if (app.focusedTaskId !== taskId || focusedTaskClosing) return false;
  updateTasksRender();
  return true;
}

/**
 * Show `taskId` in the focused view (used when a focus plan moves to its
 * next block, where the view was left showing the planner's origin task
 * or the previous block — and when a block starts with no view open).
 *
 * Animated like a normal open: when the view is closed, it opens with
 * the full opening flight (`animateFocusedView(card, true)`). When it
 * is already showing a DIFFERENT task, the swap is instant — re-running
 * the open flight from the incoming task's card while the dialog shows
 * another task would morph from the wrong source.
 */
export async function switchFocusedTask(taskId) {
  if (!tasksMap()[taskId] || document.querySelector("main")?.classList.contains("give-up-locked")) return false;
  // A close flight (e.g. a rest closing the previous block's view) is
  // still running: wait for it to settle, then open — don't drop the
  // open entirely (a block starting right after a rest would vanish).
  while (focusedTaskClosing) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (app.focusedTaskId === taskId && !focusedTaskClosing) break;
  }
  if (!tasksMap()[taskId]) return false;
  if (app.focusedTaskId === taskId) {
    renderFocusedTask({ preserveScroll: false });
    return true;
  }
  const wasOpen = !!app.focusedTaskId;
  app.focusedTaskId = taskId;
  renderFocusedTask({ preserveScroll: false });
  const root = document.getElementById("focused-task-root");
  root?.querySelector(".focused-task-back")?.focus({ preventScroll: true });
  if (!wasOpen) {
    const card = findMainTaskCard(taskId);
    if (card) await animateFocusedView(card, true);
    if (app.focusedTaskId !== taskId || focusedTaskClosing) return false;
  }
  updateTasksRender();
  return true;
}

export async function closeFocusedTask(instant = false, renderMain = true) {
  if (!app.focusedTaskId || (focusedTaskClosing && !instant)) return;
  const taskId = app.focusedTaskId;
  const root = document.getElementById("focused-task-root");
  const card = findMainTaskCard(taskId);
  const dialog = root?.querySelector(".focused-task-card");
  if (!instant && card?.isConnected) {
    focusedTaskClosing = true;
    await animateFocusedView(card, false);
    focusedTaskClosing = false;
    if (app.focusedTaskId !== taskId) return;
  }

  app.focusedTaskId = null;
  focusedTaskClosing = false;
  focusedViewAnimationVersion++;
  focusedViewAnimating = false;
  if (root) cancelFocusedViewAnimations(root);
  dialog?.classList.remove("is-flying");
  const content = dialog?.querySelector(".focused-task-content");
  if (content) content.style.position = content.style.top = "";
  dialog?.querySelectorAll(".focused-subtask-entry").forEach((row) => { row.style.clipPath = ""; });
  root?.classList.remove("active");
  dialog?.classList.remove("active");
  // Restore the exact card we hid. Looking it up by the current
  // focusedTaskId would miss the previous task's card after a switch.
  restoreHiddenSourceCard();
  const source = findMainTaskCard(taskId);
  if (source) source.style.visibility = "";
  focusedCardResizeObserver?.disconnect();
  document.body.classList.remove("focused-task-open");
  setPageInert(false);
  if (renderMain) app.render.tasks?.();
  if (!document.querySelector("main")?.classList.contains("give-up-locked")) {
    findMainTaskCard(taskId)?.querySelector(".open-task-button")?.focus({ preventScroll: true });
  }
}

export function initFocusedView() {
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("resize", syncGlass);
  }
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !app.focusedTaskId) return;
    if (document.querySelector(".modal-overlay.active")) return;
    closeFocusedTask();
  });
}
