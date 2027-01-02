// Time scales list: cards with progress blocks, pace details, the
// time-alert modal, and the edit/add/delete flows (delegated clicks).

import { app, tasksMap, scalesMap, statisticsMap, sortedScales } from "./context.js";
import { escapeHtml, getProgressElapsed, getProgressGoal } from "../core/tasks.js";
import { addCalendarDays, getCalendarDurationEnd } from "../core/dates.js";
import {
  attachDateInput,
  dateInputHtml,
  parseDateInput,
} from "./inputs.js";
import { formatDuration } from "../core/duration.js";
import { getTimeScaleStreak, hasRecordedScaleWork } from "../core/stats.js";
import {
  flattenAgendaDays,
  getWorkableTimeBetween,
  simulateWorkAllocation,
  getScaleFreeTimeMs,
  buildTimeAlert,
} from "../core/agenda.js";
import {
  expandedProgressGroups,
  hoverOnlyProgressGroups,
  timeScaleProgressGroupKey,
  updateProgressIndicator,
  attachProgressHover,
  setAllProgressItemsExpanded,
  toggleProgressGroup,
} from "../progress-morph.js";
import { checkTimeScaleDone, resetRunningTimerBaseline } from "../timer.js";
import { ring } from "../audio.js";
import { showModal, closeModal, openModal } from "./modal.js";
import { openTimeScaleStatistics } from "./statistics.js";

const PROGRESS_BLOCKS = [
  { label: "Tasks" },
  { label: "Pace", detail: true, fillClass: "center-origin-fill positive" },
  { label: "Needed pace to complete", detail: true },
  { label: "Free time used" },
  { label: "Time" },
];

function loadedAgendaFlat() {
  if (app.previewAgenda) return app.previewAgenda;
  const days = app.store?.getState?.()?.agendaDays;
  return days ? flattenAgendaDays(days) : {};
}

// Days needed for workable/free-time math: from the earliest scale start
// through the latest cycle end, plus a trailing day of slack. The agenda
// view only lazy-loads its *visible* window, which can lag the union of the
// scale windows (e.g. a scale that started earlier, or was shifted) — days
// outside the loaded window then count as fully free, so a day renders as
// 24 workable hours no matter what is busy. Ensure those days are loaded
// before computing; once cached, `ensureAgendaRange` is a no-op lookup, so
// the per-second refresh stays cheap.
const agendaDayKey = (d) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;

function agendaRangeForScales() {
  const scales = Object.values(scalesMap());
  if (!scales.length) return null;
  const now = Date.now();
  let fromMs = Infinity;
  let toMs = -Infinity;
  for (const scale of scales) {
    const startMs = new Date(scale.start).getTime();
    if (Number.isFinite(startMs)) fromMs = Math.min(fromMs, startMs);
    const endMs = getCalendarDurationEnd(scale.start, Number(scale.duration) || 0);
    if (Number.isFinite(endMs)) toMs = Math.max(toMs, endMs);
  }
  if (!Number.isFinite(fromMs)) fromMs = now;
  if (!Number.isFinite(toMs)) toMs = now;
  const from = new Date(fromMs);
  from.setHours(0, 0, 0, 0);
  const to = new Date(Math.max(toMs, now));
  to.setHours(0, 0, 0, 0);
  to.setDate(to.getDate() + 1);
  return { fromDash: agendaDayKey(from).replaceAll("/", "-"), toDash: agendaDayKey(to).replaceAll("/", "-") };
}

let ensuredScaleAgendaRange = null;
let scaleAgendaLoadPromise = null;
async function ensureScaleAgendaLoaded() {
  if (app.previewAgenda || !app.store?.ensureAgendaRange) return;
  const range = agendaRangeForScales();
  if (!range) return;
  const key = `${range.fromDash}..${range.toDash}`;
  if (ensuredScaleAgendaRange === key) return;
  if (scaleAgendaLoadPromise) return scaleAgendaLoadPromise;
  scaleAgendaLoadPromise = app.store.ensureAgendaRange(range.fromDash, range.toDash)
    .then(() => { ensuredScaleAgendaRange = key; })
    .catch(() => { /* leave unmarked so the next refresh retries */ })
    .finally(() => { scaleAgendaLoadPromise = null; });
  return scaleAgendaLoadPromise;
}

// The running task's stored elapsed only updates once per timer tick (rounded
// to whole seconds), while workable time shrinks continuously with the wall
// clock. For free-time math both must be sampled at the same instant, so use
// the live elapsed derived from the session baseline instead of the rounded
// value; otherwise free time dips by a second between ticks and snaps back.
function makeLiveElapsedGetter(nowMs) {
  return (task, scaleId) => {
    const baseline = app.startCounters?.[scaleId];
    if (!task.running || app.startTime == null || baseline == null) {
      return getProgressElapsed(task, scaleId);
    }
    const live = Math.max(
      0,
      (Number(baseline.elapsed) || 0) + Math.max(0, nowMs - Number(app.startTime)) / 1000,
    );
    if (!task.isHabit) return live;
    const time = task.times?.[scaleId] || {};
    const sessionDuration = Number(task.sessionDuration) || 0;
    const completedSessions = Number(time.sessions) || 0;
    const minimumElapsed = completedSessions * sessionDuration;
    const nextSessionLimit = Math.max(0, (completedSessions + 1) * sessionDuration - 1);
    return Math.max(minimumElapsed, Math.min(live, nextSessionLimit));
  };
}

function scaleTotals(scaleId) {
  return Object.values(tasksMap()).reduce((acc, task) => {
    const goal = Number(task.times?.[scaleId]?.goal) || 0;
    acc.elapsed += Math.min(getProgressElapsed(task, scaleId), goal);
    acc.goal += goal;
    return acc;
  }, { elapsed: 0, goal: 0 });
}

// The mobile stack and the desktop rail are two completely separate
// layouts with different markup. A resize across the 768px breakpoint must
// therefore RE-RENDER (not just let CSS restyle the other layout nodes):
// a desktop-rendered node resized down kept its rail state/classes and
// rendered as the broken cards in the mobile screenshots (truncated
// names, squashed rings, clipped icons). Wire resize once: when the
// breakpoint classification flips, re-render the scales and the tasks
// (which re-plants the task "+ New" pill). The per-second
// updateTimeScalesRender never flips classification, so it stays cheap.
let lastScalesMobile = null;
function wireScalesResizeRerender() {
  if (wireScalesResizeRerender._wired) return;
  wireScalesResizeRerender._wired = true;
  const onResize = () => {
    let nowMobile = false;
    try { nowMobile = matchMedia("(max-width: 768px)").matches; } catch { /* desktop */ }
    if (lastScalesMobile === null) lastScalesMobile = nowMobile;
    if (nowMobile === lastScalesMobile) return;
    lastScalesMobile = nowMobile;
    app.actions?.renderTimeScales?.();
    app.actions?.renderTasks?.();
  };
  try { matchMedia("(max-width: 768px)").addEventListener?.("change", onResize); } catch { /* fallback below */ }
  window.addEventListener?.("resize", onResize);
  document.addEventListener?.("resize", onResize);
}

// Desktop rail: when the cards stack taller than the viewport, drop the
// sticky pin so the whole page scrolls through them instead of the rail
// hiding its bottom cards ("rail-tall" in style.css).
function syncRailScrollMode(container) {
  if (!container) return;
  let narrow = false;
  try { narrow = matchMedia("(max-width: 768px)").matches; } catch { /* desktop */ }
  const height = container.getBoundingClientRect?.().height || 0;
  const viewport = (typeof window !== "undefined" && window.innerHeight) || Infinity;
  container.classList.toggle("rail-tall", !narrow && height + 16 > viewport);
}

function wireRailScrollMode(container) {
  if (!container || container._railScrollWired) return;
  container._railScrollWired = true;
  const sync = () => syncRailScrollMode(container);
  window.addEventListener?.("resize", sync);
  if (typeof ResizeObserver === "function") {
    try { new ResizeObserver(sync).observe(container); } catch { /* observer unavailable */ }
  }
}

export function renderTimeScales() {
  if (checkTimeScaleDone()) return;
  const container = document.getElementById("root-time-scales");
  if (!container) return;
  wireScalesResizeRerender();
  // Touch devices have no hover: tapping a mini ring toggles the rail open
  // (all cards in their horizontal rows), and tapping anywhere else on the
  // page closes it again. Mouse users never get `.rail-open` — their
  // per-card expansion is handled by the morph JS hover handlers.
  if (!container._railToggleWired) {
    container._railToggleWired = true;
    container.addEventListener("click", (event) => {
      // Mouse presses must not toggle anything (rail cards expand on
      // hover only) - this `.rail-open` path exists for touch taps.
      // On narrow screens the scales are a permanently expanded stack,
      // never a rail, so a tap there must not toggle rail state either:
      // the desktop collapsed rules keyed off that state hid the
      // stats/settings icons across every card and shifted the stack.
      let narrow = false;
      try { narrow = matchMedia("(max-width: 768px)").matches; } catch { /* desktop */ }
      if (!narrow && event.pointerType === "touch" && event.target.closest?.(".time-scale-progress-block")) {
        container.classList.toggle("rail-open");
      }
    });
    document.addEventListener("click", (event) => {
      if (!event.target.closest?.("#root-time-scales")) container.classList.remove("rail-open");
    });
  }
  const statistics = statisticsMap();

  // Phone widths render the pre-last-commit (pre-rail) scales markup;
  // desktop renders the rail head + pill. Cards start collapsed either
  // way unless the user has expanded that group.
  let mobileExpanded = false;
  try { mobileExpanded = matchMedia("(max-width: 768px)").matches; } catch { /* desktop */ }
  const renderProgressBlocks = (scaleId) => {
    const progressKey = timeScaleProgressGroupKey(scaleId);
    const groupExpanded = expandedProgressGroups.has(progressKey);
    const hoverOnly = hoverOnlyProgressGroups.has(progressKey);
    const railHoverOpen = hoverOnly && !mobileExpanded;
    const itemExpanded = groupExpanded && (!hoverOnly || railHoverOpen);
    return PROGRESS_BLOCKS.map(({ label, detail = false, fillClass = "" }) => `
      <button type="button" class="time-scale-progress-block${detail ? " detail" : ""}${itemExpanded ? " expanded" : ""}" data-progress-label="${escapeHtml(label)}" ${detail && !app.isTimeScaleDetailsVisible ? 'style="display: none;"' : ""} aria-expanded="${groupExpanded}">
        <span class="time-scale-progress-expanded-content">
          <span class="time-scale-progress-meta">${escapeHtml(label)}</span>
          <span class="progress-bar time-scale-progress-bar" data-progress="0">
            <span class="progress-bar-fill ${fillClass}" style="width: 0%;"></span>
            <svg class="progress-morph-shape" aria-hidden="true" focusable="false" preserveAspectRatio="none">
              <path class="progress-morph-track" fill-rule="evenodd"></path>
              <path class="progress-morph-fill" fill-rule="evenodd"></path>
            </svg>
            <span class="progress-indicator-value" aria-hidden="${groupExpanded}">0%</span>
            <span class="time-scale-progress-summary">
              <span class="time-scale-progress-value"></span>
              <span class="time-scale-progress-remaining"></span>
            </span>
          </span>
          <span class="time-scale-progress-expanded" aria-hidden="${!groupExpanded}"></span>
        </span>
      </button>`).join("");
  };

  const cardsHtml = sortedScales().map((scale) => {
        const streakCount = getTimeScaleStreak(scale.id, statistics);
        const totals = scaleTotals(scale.id);
        const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
        let streakClass = streakCount > 0 ? "active" : "inactive";
        if (isCompleted) streakClass += " completed";
        const startDate = new Date(scale.start);
        const endDate = addCalendarDays(startDate, Number(scale.duration) - 1);
        const startDateLabel = startDate.toLocaleDateString("en-GB", {
          day: "numeric", month: "short",
          ...(startDate.getFullYear() !== endDate.getFullYear() ? { year: "numeric" } : {}),
        });
        const endDateLabel = endDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
        const periodLabel = Number(scale.duration) === 1
          ? startDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
          : `${startDateLabel} – ${endDateLabel}`;
        return `
          <div class="time-scale${hoverOnlyProgressGroups.has(timeScaleProgressGroupKey(scale.id)) && !mobileExpanded ? " rail-card-expanded" : ""}" data-scale-id="${escapeHtml(scale.id)}">
            <div class="time-scale-header" style="display: flex; align-items: center;">
              <h3 style="margin: 0;">${escapeHtml(scale.name)}</h3>
              <div class="time-scale-period">
                <span class="time-scale-duration-badge">${escapeHtml(scale.duration)} day${Number(scale.duration) !== 1 ? "s" : ""}</span>
                <span class="time-scale-period-range">${escapeHtml(periodLabel)}</span>
              </div>
              <div class="streak-badge ${streakClass}" style="transform: scale(0.75); transform-origin: left center;">
                <svg class="flame-icon" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
                </svg>
                <span class="streak-number">${streakCount}</span>
              </div>
              <div class="time-scale-progress-section${hoverOnlyProgressGroups.has(timeScaleProgressGroupKey(scale.id)) ? " hover-expanded" : ""}">
                ${renderProgressBlocks(scale.id)}
              </div>
              <div class="stats-icon" data-action="statistics" style="cursor: pointer;">📊</div>
              <div class="edit-icon" data-action="edit" style="cursor: pointer;">⚙</div>
            </div>
          </div>`;
      }).join("");

  // On phone widths the scales render EXACTLY as before the desktop
  // rail redesign (the pre-last-commit markup): plain heading, the
  // full-width "+ New Time Scale" card first in the list, cards starting
  // collapsed. Desktop keeps the rail head + round "+ New" pill.
  container.innerHTML = mobileExpanded ? `
    <div class="time-scales-mobile-head">
      <h3 class="time-scales-heading">Time Scales</h3>
      <button type="button" class="time-scale mobile-time-scale-add" data-action="create" aria-label="New time scale"><span class="add-pill"><span class="add-plus" aria-hidden="true">+</span><span class="add-label"> New</span></span></button>
    </div>
    <div id="time-scale-list-container">
      ${cardsHtml}
    </div>` : `
    <div class="time-scales-rail-head">
      <h3 class="time-scales-rail-heading">Time Scales</h3>
      <button type="button" class="time-scale time-scale-add-btn" data-action="create" aria-label="New">
        <span class="add-pill"><span class="add-plus" aria-hidden="true">+</span><span class="add-label"> New</span></span>
      </button>
    </div>
    <div id="time-scale-list-container">
      ${cardsHtml}
    </div>`;

  wireRailScrollMode(container);
  syncRailScrollMode(container);
  attachProgressHover(container, ".time-scale-progress-section", ".time-scale-progress-section");
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(() => updateTimeScalesRender()));
  } else {
    updateTimeScalesRender();
  }
}

export function toggleDetails() {
  const expanded = !app.isTimeScaleDetailsVisible;
  setAllProgressItemsExpanded(expanded, () => {
    app.isTimeScaleDetailsVisible = expanded;
  });
  const button = document.getElementById("toggle-details-button");
  const label = button?.querySelector(".header-btn-label");
  const labelText = app.isTimeScaleDetailsVisible ? "Hide Details" : "Show Details";
  if (label) label.textContent = labelText;
  else if (button) button.textContent = labelText;
}

export function updateTimeScalesRender(agendaData = null) {
  // Load the agenda days the scales span first so busy slots outside the
  // agenda view's visible window are not silently treated as free. Explicit
  // `agendaData` (e.g. a brush preview) skips the load entirely; callers
  // without it get a render now from whatever is already loaded (so the
  // per-second refresh never stalls painting) plus a corrected re-render
  // once the missing days arrive.
  if (agendaData) {
    updateTimeScalesRenderSync(agendaData);
    return;
  }
  const range = agendaRangeForScales();
  const rangeKey = range ? `${range.fromDash}..${range.toDash}` : null;
  const missing = !app.previewAgenda && rangeKey && ensuredScaleAgendaRange !== rangeKey;
  updateTimeScalesRenderSync();
  if (missing) {
    ensureScaleAgendaLoaded().then(() => updateTimeScalesRenderSync());
  }
}

function updateTimeScalesRenderSync(agendaData = null) {
  checkTimeScaleDone();
  const flat = agendaData || loadedAgendaFlat();
  const nowMs = Date.now();
  const now = new Date(nowMs);
  const getElapsed = makeLiveElapsedGetter(nowMs);
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  const sim = simulateWorkAllocation({
    tasks: tasksMap(),
    timeScales: scalesMap(),
    agendaData: flat,
    nowMs,
    getElapsed,
  });
  const requiredWorkTodayMs = sim.requiredWorkTodayMs;
  const todayWorkableRemainingMs = getWorkableTimeBetween(nowMs, endOfDay, flat);
  const freeTimeWarningThresholdMs = 5 * 60 * 1000;
  const isBehindSchedule = requiredWorkTodayMs > 0 && todayWorkableRemainingMs < requiredWorkTodayMs;
  const isLowFreeTimeWarning = requiredWorkTodayMs > 0 && (todayWorkableRemainingMs <= freeTimeWarningThresholdMs || isBehindSchedule);
  // Never hijack another open modal (task editor, Friends, etc.). The alert
  // stays pending and appears on a later render once that modal is closed.
  const modal = document.getElementById("modal");
  const otherModalOpen = Boolean(modal?.classList.contains("active") && !modal.classList.contains("time-alert"));
  if (isLowFreeTimeWarning) {
    if (!app.hasRungToday && !otherModalOpen) {
      if (app.hasEvaluatedInitialTimeAlert) ring();
      const alert = buildTimeAlert(Math.max(0, todayWorkableRemainingMs), Math.max(0, requiredWorkTodayMs));
      const titleEl = document.getElementById("modal-title");
      const bodyEl = document.getElementById("modal-body");
      if (titleEl && bodyEl && modal) {
        titleEl.innerText = alert.title;
        bodyEl.innerHTML = alert.bodyHtml;
        modal.classList.add("time-alert");
        const submit = document.getElementById("btn-submit");
        if (submit) {
          submit.innerText = "Got it";
          submit.onclick = () => closeModal("modal");
        }
        openModal("modal");
      }
      app.hasRungToday = true;
    }
  } else if (requiredWorkTodayMs <= 0 || todayWorkableRemainingMs > Math.max(requiredWorkTodayMs, freeTimeWarningThresholdMs)) {
    app.hasRungToday = false;
  }
  if (app.hasCompletedInitialLoad) app.hasEvaluatedInitialTimeAlert = true;

  document.querySelectorAll(".time-scale[data-scale-id]").forEach((container) => {
    const scaleId = container.dataset.scaleId;
    const scale = scalesMap()[scaleId];
    if (!scale) return;

    const totals = scaleTotals(scale.id);
    const taskPercentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
    const currentTime = nowMs;
    const startTimeMs = new Date(scale.start).getTime() || currentTime;
    const durationDays = Number(scale.duration) || 0;
    const scaleEndMs = getCalendarDurationEnd(scale.start, durationDays);
    const elapsedTimeEndMs = Math.min(currentTime, scaleEndMs);
    const scaleGoalMs = Object.values(tasksMap()).reduce((sum, task) => sum + getProgressGoal(task, scale.id) * 1000, 0);
    const totalWorkableMs = getWorkableTimeBetween(startTimeMs, scaleEndMs, flat);
    const usedWorkableMs = getWorkableTimeBetween(startTimeMs, elapsedTimeEndMs, flat);
    const workableTimePercentage = totalWorkableMs > 0 ? Math.min(100, (usedWorkableMs / totalWorkableMs) * 100) : 0;
    const rawElapsedMs = Object.values(tasksMap()).reduce((sum, task) => {
      return sum + Math.min(getProgressElapsed(task, scale.id), getProgressGoal(task, scale.id)) * 1000;
    }, 0);
    const initialFreeTimeMs = totalWorkableMs - scaleGoalMs;
    const currentFreeTimeMs = getScaleFreeTimeMs(scale, {
      tasks: tasksMap(),
      timeScales: scalesMap(),
      agendaData: flat,
      nowMs,
      getElapsed,
    });
    const freeTimeUsedMs = initialFreeTimeMs - currentFreeTimeMs;
    const freeTimeUsedPercentage = initialFreeTimeMs > 0
      ? Math.min(100, Math.max(0, (freeTimeUsedMs / initialFreeTimeMs) * 100))
      : (freeTimeUsedMs > 0 ? 100 : 0);
    const requiredElapsedForFreeTimePercentage = (freeTimeUsedPercentage / 100) * totals.goal;
    const additionalElapsedNeededMs = (requiredElapsedForFreeTimePercentage - totals.elapsed) * 1000;

    container.querySelectorAll(".time-scale-progress-block").forEach((block) => {
      const label = block.dataset.progressLabel;
      const fill = block.querySelector(".progress-bar-fill");
      const valueLabel = block.querySelector(".time-scale-progress-value");
      const summaryLabel = block.querySelector(".time-scale-progress-remaining");
      const expandedLabel = block.querySelector(".time-scale-progress-expanded");
      const bar = block.querySelector(".time-scale-progress-bar");
      if (!fill || !valueLabel || !summaryLabel || !expandedLabel || !bar) return;
      let circlePercentage = 0;

      switch (label) {
        case "Tasks": {
          const displayedElapsed = Math.floor(totals.elapsed);
          const displayedRemaining = Math.max(0, totals.goal - displayedElapsed);
          const elapsedText = new Date(displayedElapsed * 1000).toISOString().substring(11, 19);
          const goalText = new Date(totals.goal * 1000).toISOString().substring(11, 19);
          const remainingText = new Date(displayedRemaining * 1000).toISOString().substring(11, 19);
          valueLabel.textContent = `${taskPercentage.toFixed(1)}%`;
          summaryLabel.textContent = `${remainingText} left`;
          expandedLabel.textContent = `${elapsedText} / ${goalText}`;
          circlePercentage = taskPercentage;
          fill.style.left = "0%";
          fill.style.width = `${Math.min(100, taskPercentage)}%`;
          fill.style.backgroundColor = "";
          break;
        }
        case "Pace": {
          const catchUpPercent = totals.goal > 0 ? Math.min(100, Math.abs(additionalElapsedNeededMs) / (totals.goal * 1000) * 100) : 0;
          const directionIsPositive = additionalElapsedNeededMs <= 0;
          const paceDifference = Math.abs(additionalElapsedNeededMs) > 0 ? formatDuration(Math.abs(additionalElapsedNeededMs)) : "0s";
          const paceStatus = additionalElapsedNeededMs >= 5 * 60 * 1000 ? "Need to work" : additionalElapsedNeededMs <= -5 * 60 * 1000 ? "Ahead of pace" : "On track";
          fill.classList.remove("positive", "negative");
          fill.classList.add(directionIsPositive ? "positive" : "negative");
          fill.style.width = `${Math.max(0, catchUpPercent)}%`;
          fill.style.backgroundColor = additionalElapsedNeededMs > 0 ? "orange" : additionalElapsedNeededMs < 0 ? "#2ecc71" : "";
          valueLabel.textContent = paceDifference;
          summaryLabel.textContent = "";
          expandedLabel.textContent = paceStatus;
          circlePercentage = catchUpPercent;
          break;
        }
        case "Needed pace to complete": {
          const remainingWorkMs = Math.max(0, scaleGoalMs - rawElapsedMs);
          const baselineRatio = initialFreeTimeMs > 0 ? (scaleGoalMs / initialFreeTimeMs) : 0;
          let ratioStr = "0x";
          let ratio = 0;
          if (remainingWorkMs === 0) {
            ratioStr = "0x";
            ratio = 0;
          } else if (currentFreeTimeMs <= 0) {
            ratioStr = "∞";
            ratio = Infinity;
          } else {
            ratio = remainingWorkMs / currentFreeTimeMs;
            ratioStr = `${Number(ratio.toFixed(2))}x`;
          }
          const wiggleRoomStr = currentFreeTimeMs < 0 ? `-${formatDuration(Math.abs(currentFreeTimeMs))}` : formatDuration(currentFreeTimeMs);
          valueLabel.textContent = ratioStr;
          summaryLabel.textContent = `${wiggleRoomStr} free`;
          expandedLabel.textContent = `${formatDuration(remainingWorkMs)} work remaining`;
          fill.style.transition = "width 0.3s ease, background-color 0.3s ease";
          fill.style.left = "0%";
          const fillPercentage = remainingWorkMs === 0 ? 0 : (ratio === Infinity ? 100 : (ratio / (ratio + 1)) * 100);
          circlePercentage = fillPercentage;
          fill.style.width = `${fillPercentage}%`;
          if (currentFreeTimeMs < 0) {
            fill.style.backgroundColor = "darkred";
          } else if (baselineRatio > 0) {
            const relativeRatio = ratio / baselineRatio;
            const hueDrop = Math.max(0, relativeRatio - 1) * 40;
            const hue = Math.max(0, 80 - hueDrop);
            fill.style.backgroundColor = `hsl(${hue}, 100%, 45%)`;
          } else {
            fill.style.backgroundColor = `hsl(80, 100%, 45%)`;
          }
          break;
        }
        case "Free time used": {
          valueLabel.textContent = `${freeTimeUsedPercentage.toFixed(1)}%`;
          const wiggleRoomStr = currentFreeTimeMs < 0 ? `-${formatDuration(Math.abs(currentFreeTimeMs))}` : formatDuration(currentFreeTimeMs);
          summaryLabel.textContent = `${wiggleRoomStr} free left`;
          expandedLabel.textContent = `${formatDuration(freeTimeUsedMs)} / ${formatDuration(Math.max(0, initialFreeTimeMs))}`;
          circlePercentage = freeTimeUsedPercentage;
          fill.style.left = "0%";
          fill.style.width = `${Math.min(100, freeTimeUsedPercentage)}%`;
          fill.style.backgroundColor = currentFreeTimeMs < 0 ? "darkred" : "";
          break;
        }
        case "Time": {
          valueLabel.textContent = `${workableTimePercentage.toFixed(1)}%`;
          summaryLabel.textContent = `${formatDuration(Math.max(0, totalWorkableMs - usedWorkableMs))} left`;
          expandedLabel.textContent = `${formatDuration(usedWorkableMs)} / ${formatDuration(totalWorkableMs)}`;
          circlePercentage = workableTimePercentage;
          fill.style.left = "0%";
          fill.style.width = `${workableTimePercentage}%`;
          fill.style.backgroundColor = "";
          break;
        }
      }
      const indicatorLabel = label === "Needed pace to complete" ? valueLabel.textContent : null;
      let color = "";
      try {
        color = getComputedStyle(fill).backgroundColor;
      } catch {}
      // After a structural re-render mid-hover the card renders expanded
      // (see renderTimeScales) but fresh bars start at _t=0; seed the
      // morph position from the block state so the per-second refresh
      // paints the open bar, not a ring, until the next hover flight.
      if (block.classList.contains("expanded") && bar._t === undefined) bar._t = 1;
      updateProgressIndicator(bar, circlePercentage, color, indicatorLabel);
    });

    const streak =
      getTimeScaleStreak(scale.id, statisticsMap()) + (taskPercentage >= 100 && totals.goal > 0 ? 1 : 0);
    const badge = container.querySelector(".streak-badge");
    if (badge) {
      badge.classList.toggle("active", streak > 0);
      badge.classList.toggle("inactive", streak === 0);
      const num = badge.querySelector(".streak-number");
      if (num) num.textContent = streak;
      badge.classList.toggle("completed", totals.goal > 0 && totals.elapsed >= totals.goal);
    }
  });
}

export async function addTimeScale() {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const newScaleId = crypto.randomUUID();
  const scales = { ...scalesMap(), [newScaleId]: { id: newScaleId, name: "New time scale", duration: 1, start: midnight.toISOString() } };
  const tasks = tasksMap();
  let runningTask = null;
  for (const task of Object.values(tasks)) {
    task.times = task.times || {};
    task.times[newScaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
    if (task.isHabit) task.times[newScaleId].goal = task.times[newScaleId].targetSessions * (Number(task.sessionDuration) || 1800);
    if (task.running) runningTask = task;
  }
  if (runningTask) {
    resetRunningTimerBaseline(runningTask);
  }
  await app.store.saveAll({ timeScales: scales, tasks });
  renderTimeScales();
  app.render.tasks?.();
  app.render.agenda?.();
}

export async function editTimeScale(id) {
  const scale = scalesMap()[id];
  if (!scale) return;
  if (!app.store.getState().statistics) await app.store.ensureSection("statistics");

  showModal({
    title: "Edit Time Scale",
    bodyHtml: `
      <div class="form-group">
        <label>Name <span style="color:red">*</span></label>
        <input type="text" id="modal-timeScaleName" value="${escapeHtml(scale.name)}">
      </div>
      <div class="form-group">
        <label>Duration (in days) <span style="color:red">*</span></label>
        <input type="number" id="modal-timeScaleDuration" value="${escapeHtml(scale.duration)}">
      </div>
      <div class="form-group">
        <label>Start Date <span style="color:red">*</span></label>
        ${dateInputHtml({ id: "modal-timeScaleStart", date: new Date(scale.start), ariaLabel: "Start date (DD/MM/YYYY)" })}
      </div>`,
    submitLabel: "Save Changes",
    extraButtonsHtml: `<button type="button" class="btn btn-danger" id="delete-button">Delete</button>`,
    onSubmit: async () => {
      const newName = document.getElementById("modal-timeScaleName").value;
      const newDuration = parseInt(document.getElementById("modal-timeScaleDuration").value, 10);
      const newStart = document.getElementById("modal-timeScaleStart").value;
      const startDate = parseDateInput(newStart);
      if (newName && !Number.isNaN(newDuration) && startDate) {
        scale.name = newName;
        scale.duration = newDuration;
        scale.start = startDate.toISOString();
        await app.store.saveAll({ timeScales: scalesMap() });
        renderTimeScales();
        app.render.tasks?.();
        app.render.agenda?.();
        closeModal("modal");
      } else {
        alert("Invalid input.");
      }
    },
    onOpen: () => {
      attachDateInput(document.getElementById("modal-timeScaleStart"));
      document.getElementById("delete-button")?.addEventListener("click", async () => {
        await deleteTimeScale(id);
      });
    },
  });
}

export async function deleteTimeScale(id) {
  const scale = scalesMap()[id];
  if (scale && confirm(`Are you sure you want to delete "${scale.name}"`)) {
    delete scalesMap()[id];
    for (const task of Object.values(tasksMap())) {
      if (task.times && task.times[id]) delete task.times[id];
    }
    await app.store.saveAll({ timeScales: scalesMap(), tasks: tasksMap() });
  }
  renderTimeScales();
  app.render.tasks?.();
  app.render.agenda?.();
  closeModal("modal");
}

export function initTimeScales() {
  if (!app._timeScalesInterval) {
    app._timeScalesInterval = setInterval(() => updateTimeScalesRender(), 1000);
  }
  const container = document.getElementById("root-time-scales");
  container?.addEventListener("click", async (event) => {
    const target = event.target;
    const actionEl = target.closest?.("[data-action]");
    const card = target.closest?.(".time-scale[data-scale-id]");
    const scaleId = card?.dataset?.scaleId;

    if (actionEl?.dataset?.action === "create") {
      await addTimeScale();
      return;
    }
    if (target.closest?.(".time-scale-progress-block")) {
      event.stopPropagation?.();
      toggleProgressGroup(target.closest(".time-scale-progress-block"));
      return;
    }
    if (!scaleId) return;
    if (actionEl?.dataset?.action === "statistics" || target.closest?.(".stats-icon")) {
      await app.store.ensureSection("statistics");
      openTimeScaleStatistics(scaleId);
      return;
    }
    if (actionEl?.dataset?.action === "edit" || target.closest?.(".edit-icon")) {
      await editTimeScale(scaleId);
    }
  });
}

export { hasRecordedScaleWork };
