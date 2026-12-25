// Per-scale statistics modal: summary cards (all-time/last ranges/best
// streak), per-task totals, and a heatmap of past cycles plus the
// ongoing preview cycle (ported from the v1 modal).

import { app, scalesMap, tasksMap, statisticsMap } from "./context.js";
import { escapeHtml, getProgressElapsed } from "../core/tasks.js";
import { formatDuration } from "../core/duration.js";
import { addCalendarDays, getCalendarDurationEnd } from "../core/dates.js";
import { isRealProgressStat, getTimeScaleStreak } from "../core/stats.js";
import { flattenAgendaDays } from "../core/agenda.js";
import { showModal, closeModal, Tooltip } from "./modal.js";

function getTimeScaleCompletion(scale) {
  if (!scale) return 0;
  const totals = Object.values(tasksMap()).reduce((acc, task) => {
    const time = task.times?.[scale.id];
    if (!time) return acc;
    const goal = Number(time.goal) || 0;
    acc.elapsed += Math.min(getProgressElapsed(task, scale.id), goal);
    acc.goal += goal;
    return acc;
  }, { elapsed: 0, goal: 0 });
  if (totals.goal <= 0) return 100;
  return Math.min(100, (totals.elapsed / totals.goal) * 100);
}

export function openTimeScaleStatistics(scaleId) {
  const statistics = statisticsMap() || {};
  const scaleStats = Object.values(statistics)
    .filter((stat) => isRealProgressStat(stat) && stat.scaleId === scaleId)
    .sort((a, b) => new Date(a.start) - new Date(b.start));

  const currentScale = scalesMap()[scaleId];
  if (currentScale) {
    scaleStats.push({
      id: "preview",
      scaleId: currentScale.id,
      name: `${currentScale.name} (Ongoing)`,
      duration: currentScale.duration,
      start: currentScale.start,
      isPreview: true,
      tasks: Object.values(tasksMap()).map((task) => ({
        id: task.id,
        name: task.name,
        isHabit: task.isHabit,
        sessions: task.times?.[scaleId]?.sessions || 0,
        targetSessions: task.times?.[scaleId]?.targetSessions || 0,
        elapsed: Math.round(getProgressElapsed(task, scaleId)),
        rawElapsed: Math.round(Number(task.times?.[scaleId]?.elapsed) || 0),
        goal: Math.round(task.times?.[scaleId]?.goal || 0),
      })),
    });
  }

  const formatStatDuration = (seconds) => formatDuration(Math.max(0, Number(seconds) || 0) * 1000);
  const formatSessions = (val) => (Number.isInteger(Number(val)) ? val : Number(val).toFixed(1));
  const getStatWork = (stat) => (stat.tasks || []).reduce(
    (total, task) => total + (task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0), 0);
  const now = Date.now();
  const getWorkSince = (days) => scaleStats
    .filter((stat) => new Date(stat.start).getTime() >= now - days * 24 * 60 * 60 * 1000)
    .reduce((total, stat) => total + getStatWork(stat), 0);

  const taskTotals = new Map();
  scaleStats.forEach((stat) => {
    (stat.tasks || []).forEach((task) => {
      const taskId = task.id || task.name;
      if (!taskTotals.has(taskId)) {
        taskTotals.set(taskId, { id: taskId, name: task.name || "Unnamed task", isHabit: task.isHabit, total: 0, cycles: 0, history: [] });
      }
      const aggregate = taskTotals.get(taskId);
      aggregate.isHabit = aggregate.isHabit || task.isHabit;
      const elapsed = task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0;
      const sessions = Number(task.sessions) || 0;
      aggregate.total += elapsed;
      aggregate.cycles++;
      aggregate.history.push({ start: stat.start, elapsed, sessions, isHabit: !!task.isHabit });
    });
  });
  const taskRows = [...taskTotals.values()].sort((a, b) => b.total - a.total);
  const totalWorkHistory = scaleStats.map((stat) => ({ start: stat.start, elapsed: getStatWork(stat), sessions: 0 }));

  let runningStreak = 0;
  scaleStats.forEach((stat) => {
    const totals = (stat.tasks || []).reduce((acc, task) => {
      acc.elapsed += Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
      acc.goal += Number(task.goal) || 0;
      return acc;
    }, { elapsed: 0, goal: 0 });
    if (totals.goal === 0 || totals.elapsed >= totals.goal) runningStreak++;
    else runningStreak = 0;
    stat.historicalStreak = runningStreak;
  });

  const highestStreak = scaleStats.reduce((highest, stat) => Math.max(highest, stat.historicalStreak || 0), 0);
  const currentStreak = getTimeScaleStreak(scaleId, statistics) + (currentScale && getTimeScaleCompletion(currentScale) >= 100 ? 1 : 0);

  const STATS_PER_ROW = 14;
  const scaleName = currentScale ? currentScale.name : (scaleStats[0]?.name || "Statistics");
  const remainder = scaleStats.length % STATS_PER_ROW;
  const emptySlotsCount = remainder === 0 ? 0 : STATS_PER_ROW - remainder;

  const styleBlock = `
    <style>
      .heatmap-square { 
        cursor: pointer; 
        transition: transform 0.1s; 
        position: relative; 
        min-width: 0; 
        min-height: 0; 
        overflow: hidden; 
      }
      .heatmap-square:hover { transform: scale(1.1); box-shadow: 0 2px 8px rgba(0,0,0,0.3); z-index: 10; }
      
      .tt-progress-bar { width: 100%; background-color: #eee; border-radius: 4px; height: 8px; overflow: hidden; margin: 4px 0 10px 0; }
      .tt-progress-fill { height: 100%; transition: width 0.3s; }
      .tt-task-row { display: flex; justify-content: space-between; font-size: 0.85em; margin-bottom: 2px; align-items: flex-end; }
      .stats-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
      .stats-summary-card { background: #f7f7f7; border: 1px solid #e3e3e3; border-radius: 6px; padding: 10px 8px; text-align: center; }
      .stats-summary-label { color: #666; font-size: 0.75em; display: block; margin-bottom: 5px; }
      .stats-summary-value { font-weight: 700; font-size: 0.95em; }
      .stats-summary-card.clickable { cursor: pointer; }
      .stats-summary-card.clickable:hover, .stats-summary-card.clickable.selected { border-color: #4b8f29; background: #f7fbf4; }
      .stats-streak-card { display: flex; align-items: center; justify-content: center; gap: 5px; }
      .task-stat-row { border: 1px solid #e3e3e3; background: #fff; border-radius: 6px; padding: 9px 10px; cursor: pointer; text-align: left; width: 100%; }
      .task-stat-row:hover, .task-stat-row.selected { border-color: #4b8f29; background: #f7fbf4; }
      .task-stat-bar { height: 6px; border-radius: 3px; background: #e5e5e5; overflow: hidden; margin-top: 6px; }
      .task-stat-bar-fill { height: 100%; background: #65a33d; }
      .task-history-chart { width: 100%; height: 112px; display: block; overflow: visible; }
      .task-history-chart polyline { fill: none; stroke: #65a33d; stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
      .task-history-chart circle { fill: #fff; stroke: #65a33d; stroke-width: 2; }
      .task-history-chart text { fill: #666; font-size: 9px; }
      @media (max-width: 520px) { .stats-summary { grid-template-columns: repeat(2, 1fr); } }
    </style>
  `;

  const flameSvg = (size = 24) => `<svg class="flame-icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor"><path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/></svg>`;
  const allTimeWork = scaleStats.reduce((total, stat) => total + getStatWork(stat), 0);

  const bodyHtml = `
    ${styleBlock}
    <div class="stats-summary">
      <button type="button" class="stats-summary-card clickable" id="total-work-stat" style="font: inherit;"><span class="stats-summary-label">All time</span><span class="stats-summary-value">${formatStatDuration(allTimeWork)}</span></button>
      <div class="stats-summary-card"><span class="stats-summary-label">Last week</span><span class="stats-summary-value">${formatStatDuration(getWorkSince(7))}</span></div>
      <div class="stats-summary-card"><span class="stats-summary-label">Last month</span><span class="stats-summary-value">${formatStatDuration(getWorkSince(30))}</span></div>
      <div class="stats-summary-card"><span class="stats-summary-label">Last year</span><span class="stats-summary-value">${formatStatDuration(getWorkSince(365))}</span></div>
      <div class="stats-summary-card stats-streak-card" style="flex-direction: column;"><span class="stats-summary-label" style="margin: 0;">Best streak</span><div class="streak-badge active ${currentStreak === highestStreak ? "highest" : ""}" style="transform: scale(0.52); transform-origin: center; margin: -12px 0; text-shadow: none;">${flameSvg()}<span class="streak-number">${highestStreak}</span></div></div>
    </div>
    <div style="font-weight: 700; margin: 4px 0 8px;">Work by task</div>
    <div id="task-statistics-list" style="display: grid; gap: 7px; margin-bottom: 14px;">
      ${taskRows.length ? taskRows.map((task) => `
        <button type="button" class="task-stat-row" data-task-id="${escapeHtml(task.id)}">
          <div style="display: flex; justify-content: space-between; gap: 8px;"><strong style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(task.name)}</strong><span>${formatStatDuration(task.total)} total</span></div>
          <div style="display: flex; justify-content: space-between; color: #666; font-size: 0.8em; margin-top: 3px;"><span>${task.cycles} cycle${task.cycles === 1 ? "" : "s"}</span><span>${formatStatDuration(task.total / task.cycles)} average / cycle</span></div>
          <div class="task-stat-bar"><div class="task-stat-bar-fill" style="width: ${taskRows[0].total ? (task.total / taskRows[0].total) * 100 : 0}%;"></div></div>
        </button>`).join("") : '<div style="color: #666; padding: 8px 0;">No task time recorded yet.</div>'}
    </div>
    <div id="task-statistics-detail" style="display: none; border-top: 1px solid #eee; padding-top: 10px;"></div>
    <div id="modal-statistics-container" style="max-height: 60vh; overflow-y: auto; display: grid; grid-template-columns: repeat(${STATS_PER_ROW}, 1fr); gap: 5px; padding: 5px; margin-top: 10px;">
      ${scaleStats.map((stat, index) => {
        const totals = (stat.tasks || []).reduce((acc, task) => {
          acc.elapsed += Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
          acc.goal += Number(task.goal) || 0;
          return acc;
        }, { elapsed: 0, goal: 0 });
        const percentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
        const clamped = Math.min(100, Math.max(0, percentage));
        const hue = (clamped / 100) * 120;
        const border = stat.isPreview ? "dashed" : "solid";
        const borderColor = percentage >= 100 ? "hsl(120, 100%, 45%)" : "hsl(0, 100%, 45%)";

        let opacity = "1";
        if (stat.isPreview && currentScale && percentage < 100) {
          const scaleStartMs = new Date(currentScale.start).getTime();
          const scaleEndMs = getCalendarDurationEnd(currentScale.start, currentScale.duration);
          const scaleDurationMs = scaleEndMs - scaleStartMs;
          const nowMs = Date.now();
          const slotDurationMs = 15 * 60 * 1000;
          let totalExcludedTimeMs = 0;
          let passedExcludedTimeMs = 0;
          const agendaDays = app.store?.getState?.()?.agendaDays;
          const agenda = agendaDays ? flattenAgendaDays(agendaDays) : {};
          Object.entries(agenda).forEach(([key, block]) => {
            if (!block?.busy) return;
            // Flat maps key slots by ISO instant; legacy blocks embed it.
            const blockStartMs = new Date(block.iso || key).getTime();
            if (blockStartMs >= scaleStartMs && blockStartMs < scaleEndMs) {
              totalExcludedTimeMs += slotDurationMs;
              passedExcludedTimeMs += Math.max(0, Math.min(slotDurationMs, nowMs - blockStartMs));
            }
          });
          const totalTimeMs = scaleDurationMs - totalExcludedTimeMs;
          const rawTimeUsedMs = nowMs - scaleStartMs;
          const timeUsedMs = rawTimeUsedMs - passedExcludedTimeMs;
          const timeRatio = totalTimeMs > 0 && !Number.isNaN(timeUsedMs)
            ? Math.min(1, Math.max(0, timeUsedMs / totalTimeMs))
            : 0;
          opacity = timeRatio.toFixed(3);
        }

        const streakDisplay = stat.historicalStreak > 0 ? `
          <div style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none;">
            <div class="streak-badge active" style="transform: scale(0.65); transform-origin: center; margin: 0; text-shadow: none;">${flameSvg(24)}<span class="streak-number" style="position: relative; top: -2px;">${stat.historicalStreak}</span></div>
          </div>` : "";
        return `
          <div class="heatmap-square time-scale" data-index="${index}"
            style="margin: 0; border-radius: 6px; border: 2px ${border} ${borderColor}; background-color: hsl(${hue}, 100%, 45%); box-shadow: inset 0 0 0 1px rgba(0,0,0,0.15); aspect-ratio: 1; opacity:${opacity}; display: flex; align-items: center; justify-content: center; color: white;">
            ${streakDisplay}
          </div>`;
      }).join("")}
      ${Array.from({ length: emptySlotsCount }).map(() => `
        <div class="heatmap-square" style="margin: 0; border-radius: 6px; background-color: #f0f0f0; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.05); aspect-ratio: 1;"></div>`).join("")}
    </div>`;

  showModal({
    title: `Statistics for ${scaleName}`,
    bodyHtml,
    submitLabel: "Close",
    onSubmit: () => {
      Tooltip.hide();
      closeModal("modal");
    },
    onOpen: () => {
      const cancelButton = document.getElementById("modal-cancel");
      if (cancelButton) cancelButton.style.display = "none";

      const renderHistoryChart = (title, history, isHabit = false) => {
        const detail = document.getElementById("task-statistics-detail");
        if (!detail || !history.length) return;
        detail.style.display = "block";

        const buildChartSvg = (chartTitle, dataKey, formatFn, fallbackMax, chartHistory = history, pointFilter = () => true) => {
          const visibleHistory = chartHistory.filter(pointFilter);
          const maxVal = Math.max(...visibleHistory.map((item) => item[dataKey]), fallbackMax);
          const averageVal = visibleHistory.length
            ? visibleHistory.reduce((total, item) => total + item[dataKey], 0) / visibleHistory.length
            : 0;
          const chartWidth = 360;
          const chartHeight = 82;
          const chartPadding = { top: 10, right: 12, bottom: 20, left: 34 };
          const chartInnerWidth = chartWidth - chartPadding.left - chartPadding.right;
          const chartInnerHeight = chartHeight - chartPadding.top - chartPadding.bottom;
          const chartPoints = chartHistory.map((item, index) => {
            const x = chartPadding.left + (chartHistory.length === 1 ? chartInnerWidth / 2 : index * chartInnerWidth / (chartHistory.length - 1));
            const y = chartPadding.top + chartInnerHeight - (item[dataKey] / maxVal) * chartInnerHeight;
            return { ...item, x, y, visible: pointFilter(item), date: new Date(item.start).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) };
          });

          const pointSegments = [];
          chartPoints.forEach((point) => {
            if (!point.visible) {
              pointSegments.push([]);
            } else if (!pointSegments.length) {
              pointSegments.push([point]);
            } else {
              pointSegments[pointSegments.length - 1].push(point);
            }
          });
          const lines = pointSegments
            .filter((segment) => segment.length > 1)
            .map((segment) => `<polyline points="${segment.map((point) => `${point.x},${point.y}`).join(" ")}" />`)
            .join("");
          const averageY = chartPadding.top + chartInnerHeight - (averageVal / maxVal) * chartInnerHeight;

          return `
            <div style="margin-bottom: 12px;">
              <strong>${escapeHtml(chartTitle)}</strong>
              <svg class="task-history-chart" viewBox="0 0 ${chartWidth} ${chartHeight}" role="img" aria-label="${escapeHtml(chartTitle)}">
                <line x1="${chartPadding.left}" y1="${chartPadding.top}" x2="${chartPadding.left}" y2="${chartPadding.top + chartInnerHeight}" stroke="#aaa" />
                <line x1="${chartPadding.left}" y1="${averageY}" x2="${chartWidth - chartPadding.right}" y2="${averageY}" stroke="#eee" stroke-dasharray="2 2" />
                <line x1="${chartPadding.left}" y1="${chartPadding.top + chartInnerHeight}" x2="${chartWidth - chartPadding.right}" y2="${chartPadding.top + chartInnerHeight}" stroke="#ddd" />
                <text x="${chartPadding.left - 4}" y="${chartPadding.top + 3}" text-anchor="end">${formatFn(maxVal)}</text>
                <text x="${chartPadding.left - 4}" y="${averageY + 3}" text-anchor="end">${formatFn(averageVal)}</text>
                <text x="${chartPadding.left - 4}" y="${chartPadding.top + chartInnerHeight + 3}" text-anchor="end">0</text>
                ${lines}
                ${chartPoints.filter((point) => point.visible).map((point) => `<circle cx="${point.x}" cy="${point.y}" r="3"><title>${point.date}:${formatFn(point[dataKey])}</title></circle>`).join("")}
                <text x="${chartPadding.left}" y="${chartHeight - 4}">${chartPoints[0].date}</text>
                <text x="${chartWidth - chartPadding.right}" y="${chartHeight - 4}" text-anchor="end">${chartPoints[chartPoints.length - 1].date}</text>
              </svg>
            </div>`;
        };

        let chartsHtml = buildChartSvg(`${title} (Time) by cycle`, "elapsed", formatStatDuration, 1);
        const habitHistory = history.filter((item) => item.isHabit);
        if (isHabit && habitHistory.length > 0) {
          chartsHtml += buildChartSvg(`${title} (Sessions) by cycle`, "sessions", formatSessions, 1, history, (item) => item.isHabit);
        }
        detail.innerHTML = chartsHtml;
      };

      document.querySelectorAll(".task-stat-row").forEach((row) => {
        row.addEventListener("click", () => {
          const task = taskTotals.get(row.dataset.taskId);
          if (!task) return;
          document.querySelectorAll(".task-stat-row").forEach((item) => item.classList.remove("selected"));
          document.getElementById("total-work-stat")?.classList.remove("selected");
          row.classList.add("selected");
          renderHistoryChart(task.name, task.history, task.isHabit);
        });
      });

      document.getElementById("total-work-stat")?.addEventListener("click", (event) => {
        document.querySelectorAll(".task-stat-row").forEach((item) => item.classList.remove("selected"));
        event.currentTarget.classList.add("selected");
        renderHistoryChart("Total work", totalWorkHistory, false);
      });

      document.querySelectorAll(".heatmap-square.time-scale").forEach((square) => {
        Tooltip.bind(square, (el) => {
          const index = el.getAttribute("data-index");
          if (!index) {
            return `<div style="text-align: center; color: #666; padding: 20px 10px;">No data available<br>When this time scale is over, you will see your work here</div>`;
          }
          const stat = scaleStats[Number(index)];
          if (!stat) return "";

          const totals = (stat.tasks || []).reduce((acc, task) => {
            acc.elapsed += Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
            acc.goal += Number(task.goal) || 0;
            return acc;
          }, { elapsed: 0, goal: 0 });

          const percentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
          const hue = (Math.min(100, Math.max(0, percentage)) / 100) * 120;

          const startStr = new Date(stat.start).toLocaleDateString("en-GB");
          const endStr = addCalendarDays(new Date(stat.start), Number(stat.duration) - 1).toLocaleDateString("en-GB");
          const dateRange = Number(stat.duration) === 1 ? startStr : `${startStr} - ${endStr}`;

          const tasksHtml = (stat.tasks || []).slice().sort((a, b) => {
            const aRatio = (Number(a.rawElapsed) || 0) / (Number(a.goal) || 1);
            const bRatio = (Number(b.rawElapsed) || 0) / (Number(b.goal) || 1);
            return bRatio - aRatio;
          }).map((task) => {
            const taskGoal = Number(task.goal) || 0;
            if (taskGoal <= 0) return "";

            const taskElapsed = task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0;
            const taskProgressElapsed = Number(task.elapsed) || 0;
            const taskProgress = (taskProgressElapsed / taskGoal) * 100;
            const taskHue = (Math.min(100, Math.max(0, taskProgress)) / 100) * 120;

            let statsText = "";
            if (task.isHabit) {
              statsText = `${task.sessions || 0} / ${task.targetSessions || 0} (${formatDuration(taskElapsed * 1000)})`;
            } else {
              statsText = `${formatDuration(taskElapsed * 1000)} / ${formatDuration(taskGoal * 1000)}`;
            }

            return `
              <div class="tt-task-row">
                <span style="font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 140px;">${escapeHtml(task.name)}</span>
                <span style="color: #666;">
                  ${statsText} 
                  <strong style="color:#333; margin-left: 5px;">${taskProgress.toFixed(1)}%</strong>
                </span>
              </div>
              <div class="tt-progress-bar">
                <div class="tt-progress-fill" style="width: ${Math.min(100, taskProgress)}%; background-color: hsl(${taskHue}, 100%, 45%);"></div>
              </div>`;
          }).join("");

          return `
            <div style="font-weight: bold; font-size: 1.1em; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 6px;">
              ${dateRange} ${String(stat.name || "").endsWith("(Ongoing)") ? "(Ongoing)" : ""}
            </div>
            ${stat.tasks && stat.tasks.length > 0 ? `
            <div class="tt-task-row" style="font-weight: bold; margin-top: 10px;">
              <span>Total Completion</span>
              <span>${formatDuration(totals.elapsed * 1000)} /${formatDuration(totals.goal * 1000)} <span style="margin-left: 5px;">${percentage.toFixed(1)}%</span></span>
            </div>
            <div class="tt-progress-bar" style="margin-bottom: 15px; height: 10px;">
              <div class="tt-progress-fill" style="width: ${Math.min(100, percentage)}%; background-color: hsl(${hue}, 100%, 45%);"></div>
            </div>
            <div style="font-weight: bold; margin-bottom: 6px;">Task Breakdown</div>` : '<div style="text-align: center; color: #666; padding: 10px 0;">No tasks recorded for this time scale.</div><div style="text-align: center; color: #666; padding: 10px 0;">By definition, you have done all of your tasks.</div>'}
            ${tasksHtml}`;
        });
      });
    },
  });
}
