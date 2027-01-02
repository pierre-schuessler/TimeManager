// Task list rendering, task/subtask modals, and progress rows.
// v2 uses real listeners + delegation instead of inline onclick handlers.

import { app, tasksMap, scalesMap, sortedTasks } from "./context.js";
import { escapeHtml, normalizeSubtasks, getHabitProgress, getProgressGoal, getProgressElapsed } from "../core/tasks.js";
import {
  attachDurationInputGuards,
  readDurationInput,
  formatDurationInput,
} from "../core/duration.js";
import { getLocalYYYYMMDD } from "../core/dates.js";
import {
  attachDateInput,
  dateInputHtml,
  formatDateDDMMYYYY,
  parseDateInput,
} from "./inputs.js";
import {
  expandedProgressGroups,
  hoverOnlyProgressGroups,
  taskProgressGroupKey,
  updateProgressIndicator,
  attachProgressHover,
} from "../progress-morph.js";
import { showModal, closeModal, Tooltip } from "./modal.js";
import { toggleTask, snapSession, isActivelyWorking } from "../timer.js";
import { updateFocusButtonLabel } from "./focus.js";

const fmtHMS = (secs) => new Date(Math.max(0, secs) * 1000).toISOString().substring(11, 19);

export function renderTaskProgressList(task, firstRender = false, inFocusedView = false) {
  const progressKey = taskProgressGroupKey(task.id);
  const groupExpanded = inFocusedView || expandedProgressGroups.has(progressKey);
  const hoverOnly = !inFocusedView && hoverOnlyProgressGroups.has(progressKey);
  const itemExpanded = groupExpanded && !hoverOnly;

  const rows = Object.values(scalesMap())
    .filter((scale) => task.times?.[scale.id] && getProgressGoal(task, scale.id) > 0)
    .map((scale) => {
      const time = task.times[scale.id];
      const goal = getProgressGoal(task, scale.id);
      const elapsed = Number(time.elapsed) || 0;
      let indicatorLabel, labelMiddle, labelRight, expandedDetail, progress;
      if (task.isHabit) {
        const sessions = Number(time.sessions) || 0;
        const targetSessions = Number(time.targetSessions) || 0;
        const sessionsLeft = Math.max(0, targetSessions - sessions);
        progress = firstRender ? 0 : getHabitProgress(task, scale.id);
        indicatorLabel = `${sessions} / ${targetSessions}`;
        labelMiddle = indicatorLabel;
        labelRight = `${sessionsLeft} session${sessionsLeft === 1 ? "" : "s"} left`;
        expandedDetail = `${sessions} / ${targetSessions} sessions · ${fmtHMS(elapsed)} tracked`;
      } else {
        progress = firstRender ? 0 : (goal > 0 ? (elapsed / goal) * 100 : 0);
        indicatorLabel = `${Math.round(progress)}%`;
        labelMiddle = `${progress.toFixed(1)}%`;
        const remaining = Math.max(0, goal - elapsed);
        labelRight = `${fmtHMS(remaining)} left`;
        expandedDetail = `${fmtHMS(elapsed)} / ${fmtHMS(goal)}`;
      }
      const circleProgress = Math.max(0, Math.min(100, progress));
      return `<button type="button" class="task-progress-row${itemExpanded ? " expanded" : ""}"
        data-scale-id="${escapeHtml(scale.id)}" data-task-id="${escapeHtml(task.id)}"
        aria-expanded="${groupExpanded}">
        <span class="task-progress-expanded-content">
          <span class="task-progress-title">${escapeHtml(scale.name)}</span>
          <span class="progress-bar task-progress-bar" data-progress="${circleProgress / 100}" data-indicator-percent="${progress}" data-indicator-label="${escapeHtml(indicatorLabel)}">
            <span class="progress-bar-fill" style="width: ${Math.min(progress, 100)}%;"></span>
            <svg class="progress-morph-shape" aria-hidden="true" focusable="false" preserveAspectRatio="none">
              <path class="progress-morph-track" fill-rule="evenodd"></path>
              <path class="progress-morph-fill" fill-rule="evenodd"></path>
            </svg>
            <span class="progress-indicator-value" aria-hidden="${groupExpanded}">${indicatorLabel}</span>
            <span class="task-progress-summary">
              <span class="task-progress-percent">${labelMiddle}${task.isHabit ? "" : ""}</span>
              <span class="task-progress-remaining">${labelRight}</span>
            </span>
          </span>
          <span class="task-progress-details" aria-hidden="${!groupExpanded}">${expandedDetail}</span>
        </span>
      </button>`;
    })
    .join("");

  return `<div class="task-progress-list${hoverOnly ? " hover-expanded" : ""}">${rows}</div>`;
}

export function updateTaskProgress(task, container) {
  if (!task || !container) return;
  for (const row of container.querySelectorAll(".task-progress-row")) {
    const scaleId = row.dataset.scaleId;
    const scale = scalesMap()[scaleId];
    const time = task.times?.[scaleId];
    if (!scale || !time) continue;
    const goal = getProgressGoal(task, scaleId);
    const elapsed = Number(time.elapsed) || 0;
    const bar = row.querySelector(".task-progress-bar");
    const fill = row.querySelector(".progress-bar-fill");
    const percentEl = row.querySelector(".task-progress-percent");
    const remainingEl = row.querySelector(".task-progress-remaining");
    const detailsEl = row.querySelector(".task-progress-details");

    let progress, indicatorLabel;
    if (task.isHabit) {
      const sessions = Number(time.sessions) || 0;
      const targetSessions = Number(time.targetSessions) || 0;
      const sessionsLeft = Math.max(0, targetSessions - sessions);
      progress = getHabitProgress(task, scaleId);
      indicatorLabel = `${sessions} / ${targetSessions}`;
      if (percentEl) percentEl.textContent = indicatorLabel;
      if (remainingEl) remainingEl.textContent = `${sessionsLeft} session${sessionsLeft === 1 ? "" : "s"} left`;
      if (detailsEl) detailsEl.textContent = `${sessions} / ${targetSessions} sessions · ${fmtHMS(elapsed)} tracked`;
    } else {
      progress = goal > 0 ? (elapsed / goal) * 100 : 0;
      indicatorLabel = `${Math.round(progress)}%`;
      if (percentEl) percentEl.textContent = `${progress.toFixed(1)}%`;
      const remaining = Math.max(0, goal - elapsed);
      if (remainingEl) remainingEl.textContent = `${fmtHMS(remaining)} left`;
      if (detailsEl) detailsEl.textContent = `${fmtHMS(elapsed)} / ${fmtHMS(goal)}`;
    }
    if (fill) fill.style.width = `${Math.min(100, progress)}%`;
    if (bar) {
      let color = "";
      try {
        color = fill ? getComputedStyle(fill).backgroundColor : "";
      } catch {}
      updateProgressIndicator(bar, progress, color, indicatorLabel);
    }
  }
}

export function updateTasksRender() {
  const cards = [...document.querySelectorAll("#task-list-container > .task[data-task-id]")];
  const tasks = sortedTasks();
  cards.forEach((card, index) => {
    const task = tasks[index];
    if (!task) return;
    card.classList.toggle("active", isActivelyWorking(task));
    updateTaskProgress(task, card);
  });

  // Focused card live update.
  const focusedCard = document.querySelector("#focused-task-root .focused-task-card");
  if (focusedCard && app.focusedTaskId) {
    const task = tasksMap()[app.focusedTaskId];
    if (task) {
      // While the view is flying (open/close animation), don't flip
      // .active: the green glass (:has(.active)) would snap mid-morph.
      // The flight's end-state render settles the highlight instead.
      if (!focusedCard.classList.contains("is-flying")) {
        focusedCard.classList.toggle("active", isActivelyWorking(task));
      }
      focusedCard.dataset.taskId = task.id;
      const nameEl = focusedCard.querySelector(".focused-task-name");
      if (nameEl) nameEl.textContent = task.name;
      const timerBtn = focusedCard.querySelector('[data-task-action="timer"]');
      if (timerBtn) timerBtn.textContent = task.running ? "Stop timer" : "Start timer";
      // The Focus/plan button beside it shows the live plan countdown;
      // refresh its label too (the planner wiring lives on the button
      // element, so only its text changes, never a full re-render).
      updateFocusButtonLabel(focusedCard, task.id);
      updateTaskProgress(task, focusedCard);
    }
  }
}

export function findMainTaskCard(taskId) {
  return [...document.querySelectorAll("#task-list-container > .task[data-task-id]")]
    .find((el) => el.dataset.taskId === taskId) || null;
}

export function renderTasks() {
  const container = document.getElementById("root-tasks");
  if (!container) return;
  const tasks = sortedTasks();
  const firstRender = container.innerHTML === "";

  if (app.focusedTaskId && !tasksMap()[app.focusedTaskId]) {
    app.actions.closeFocusedTask?.(true, false);
  }

  const cards = tasks
    .map((task) => {
      const sTaskId = escapeHtml(task.id);
      // Highlight follows WORK phase, not raw `running`: during a plan's
      // rest the task is still running but must not flash green on the
      // fresh render (the next tick removing it would fade it to white).
      return `<div class="task ${isActivelyWorking(task) ? "active" : ""}" data-task-id="${sTaskId}" style="cursor:pointer;">
        <div class="task-main-content">
          <div class="task-title-row">
            <h3 class="task-title">${escapeHtml(task.name)}</h3>
            ${renderTaskProgressList(task, firstRender)}
            <div class="task-title-actions" style="display:flex;gap:10px;">
              ${task.isHabit ? `<button type="button" class="btn btn-primary btn-sm btn-snap" data-action="snap">+1</button>` : ""}
              <button type="button" class="open-task-button" data-action="open" aria-label="Open task">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>
              </button>
              <button type="button" class="btn btn-sm btn-edit edit-icon" data-action="edit" aria-label="Edit task">⚙</button>
            </div>
          </div>
          <div class="subtask-area" style="margin:15px 0;">
            <div class="task focused-new-subtask" data-action="new-subtask" style="text-align:center;cursor:pointer;padding:5px;font-size:0.9em;margin-bottom:10px;">+ New subtask</div>
          </div>
        </div>
      </div>`;
    })
    .join("");

  container.innerHTML = `
    <div class="tasks-head">
      <h3 class="tasks-heading">To-do List</h3>
      <button type="button" class="task-add-btn" data-action="create-task" aria-label="New task"><span class="add-pill"><span class="add-plus" aria-hidden="true">+</span><span class="add-label"> New</span></span></button>
    </div>
    <div id="task-list-container">
      ${cards}
    </div>`;

  attachProgressHover(container, ".task-progress-list", ".task-title-row");
  if (app.focusedTaskId && tasksMap()[app.focusedTaskId]) {
    app.render.focused?.();
  }
  if (firstRender && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      updateTasksRender();
      attachSubtaskDeadlineTooltips();
    }));
  } else {
    attachSubtaskDeadlineTooltips();
  }
}

export function attachSubtaskDeadlineTooltips() {
  document.querySelectorAll(".subtask-deadline-tag").forEach((tag) => {
    Tooltip.bind(tag, (el) => {
      const taskId = el.dataset.taskId;
      const subtaskId = el.dataset.subtaskId;
      const task = tasksMap()[taskId];
      const subtask = task?.subtasks?.[subtaskId];
      if (!subtask) return null;
      let html = `<div><strong>${escapeHtml(subtask.name)}</strong></div>`;
      html += `<div>Task: ${escapeHtml(task.name)}</div>`;
      if (subtask.deadline) {
        html += `<div>Due: ${new Date(subtask.deadline).toLocaleDateString("en-GB")}</div>`;
      }
      if (subtask.cycle) {
        html += `<div>Repeats: Every ${subtask.cycle > 1 ? subtask.cycle + " " : ""}day${subtask.cycle > 1 ? "s" : ""}</div>`;
      }
      return html;
    });
  });
}

export async function createNewTask() {
  const times = {};
  for (const scale of Object.values(scalesMap())) {
    times[scale.id] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
  }
  const newId = crypto.randomUUID();
  const task = {
    id: newId,
    name: "New Task",
    isHabit: false,
    sessionDuration: 1800,
    times,
    running: false,
    subtasks: {},
    order: Object.keys(tasksMap()).length,
  };
  // Insert into the cache directly; persisted on modal submit (like v1).
  const stateTasks = app.store.getState().tasks;
  if (stateTasks) stateTasks[newId] = task;
  await openEditTask(newId, true);
}

export async function openEditTask(id, creation = false) {
  const task = tasksMap()[id];
  if (!task) return;
  if (task.running) {
    alert("Please stop the task before editing it.");
    return;
  }
  const tasks = sortedTasks();
  const taskIndex = tasks.findIndex((t) => t.id === id);
  const scales = Object.values(scalesMap());

  const habitFields = scales
    .map((scale) => {
      const time = task.times?.[scale.id] || {};
      return `<div style="display: flex; gap: 15px; margin-bottom: 10px; flex-wrap: wrap;">
        <div class="form-group" style="flex: 1; margin-bottom: 0;">
          <label for="modal-completed-${escapeHtml(scale.id)}">${escapeHtml(scale.name)} Completed Sessions</label>
          <input type="number" id="modal-completed-${escapeHtml(scale.id)}" value="${Number(time.sessions) || 0}" min="0" style="width: 100%;">
        </div>
        <div class="form-group" style="flex: 1; margin-bottom: 0;">
          <label for="modal-target-${escapeHtml(scale.id)}">${escapeHtml(scale.name)} Target Sessions <span style="color:red">*</span></label>
          <input type="number" id="modal-target-${escapeHtml(scale.id)}" value="${Number(time.targetSessions) || 1}" min="0" style="width: 100%;">
        </div>
        <div class="form-group" style="flex: 1 1 100%; margin-bottom: 0;">
          <label for="modal-elapsed-${escapeHtml(scale.id)}">${escapeHtml(scale.name)} Elapsed Time</label>
          <input type="text" class="duration-input" id="modal-elapsed-${escapeHtml(scale.id)}" value="${formatDurationInput(Number(time.elapsed) || 0)}" placeholder="e.g. 1h 30min" aria-label="${escapeHtml(scale.name)} elapsed time">
        </div>
      </div>`;
    })
    .join("");

  const standardFields = scales
    .map((scale) => {
      const time = task.times?.[scale.id] || {};
      return `<div class="form-group">
        <label>${escapeHtml(scale.name)} <span style="color:red">*</span></label>
        <div class="duration-input-pair">
          <div class="form-group">
            <label for="modal-task-${escapeHtml(scale.id)}-elapsed">Elapsed</label>
            <input type="text" class="duration-input" id="modal-task-${escapeHtml(scale.id)}-elapsed"
              value="${formatDurationInput(Number(time.elapsed) || 0)}" placeholder="e.g. 1h 30min">
          </div>
          <span class="duration-input-separator" aria-hidden="true">/</span>
          <div class="form-group">
            <label for="modal-task-${escapeHtml(scale.id)}-goal">Goal</label>
            <input type="text" class="duration-input" id="modal-task-${escapeHtml(scale.id)}-goal"
              value="${formatDurationInput(Number(time.goal) || 3600)}" placeholder="e.g. 2h">
          </div>
        </div>
      </div>`;
    })
    .join("");

  const helpText = `<p class="duration-input-help">Use h, min, and s as needed (e.g. 1h 30min 15s). Bare numbers mean minutes, or seconds after minutes.</p>`;

  const bodyHtml = `
    <div class="form-group">
      <label for="modal-taskName">Name <span style="color:red">*</span></label>
      <input type="text" id="modal-taskName" value="${escapeHtml(task.name)}">
    </div>
    <div class="form-group" style="margin: var(--spacing-lg) 0;">
      <label><input type="checkbox" id="modal-isHabit" ${task.isHabit ? "checked" : ""}> Track by sessions</label>
    </div>
    <div id="habit-view" style="display:${task.isHabit ? "block" : "none"};">
      ${helpText}
      <div class="form-group">
        <label for="modal-session-duration">Time per session <span style="color:red">*</span></label>
        <input type="text" class="duration-input" id="modal-session-duration" value="${formatDurationInput(task.sessionDuration || 1800)}" placeholder="e.g. 1h 30min" aria-label="Time per session">
      </div>
      ${habitFields}
    </div>
    <div id="standard-view" style="display:${task.isHabit ? "none" : "block"};">
      ${helpText}
      ${standardFields}
    </div>`;

  const extraButtons = [
    taskIndex > 0 ? `<button type="button" class="btn btn-secondary" id="move-up-button" style="margin-right: 5px;">Move Up</button>` : "",
    `<button type="button" class="btn btn-danger" id="delete-button" style="margin-right: 5px;">Delete</button>`,
  ].join("");

  showModal({
    title: creation ? "Create Task" : "Edit Task",
    bodyHtml,
    submitLabel: creation ? "Create" : "Save Changes",
    enterClassName: "mgr-modal-enter",
    extraButtonsHtml: extraButtons,
    onSubmit: async () => {
      const newName = document.getElementById("modal-taskName").value;
      if (!newName.trim()) {
        alert("Invalid input. Please try again.");
        return;
      }
      const newIsHabit = document.getElementById("modal-isHabit").checked;
      if (newIsHabit !== task.isHabit) {
        const proceed = confirm(
          "Changing the task type will reset your current progress for this task. Are you sure you want to continue?",
        );
        if (!proceed) {
          if (creation) {
            delete app.store.getState().tasks[id];
          }
          return;
        }
      }

      if (newIsHabit) {
        const sessionDuration = readDurationInput(document.getElementById("modal-session-duration"));
        if (sessionDuration === null) return;
        const collected = [];
        for (const scale of scales) {
          const elapsed = readDurationInput(document.getElementById(`modal-elapsed-${scale.id}`));
          if (elapsed === null) return;
          collected.push({
            scaleId: scale.id,
            elapsed,
            targetSessions: parseInt(document.getElementById(`modal-target-${scale.id}`).value, 10) || 0,
            sessions: parseInt(document.getElementById(`modal-completed-${scale.id}`).value, 10) || 0,
          });
        }
        task.sessionDuration = sessionDuration;
        for (const entry of collected) {
          task.times[entry.scaleId] = {
            ...(task.times[entry.scaleId] || {}),
            elapsed: entry.elapsed,
            sessions: entry.sessions,
            targetSessions: entry.targetSessions,
            goal: entry.targetSessions * sessionDuration,
          };
        }
      } else {
        const collected = [];
        for (const scale of scales) {
          const elapsed = readDurationInput(document.getElementById(`modal-task-${scale.id}-elapsed`));
          if (elapsed === null) return;
          const goal = readDurationInput(document.getElementById(`modal-task-${scale.id}-goal`));
          if (goal === null) return;
          collected.push({ scaleId: scale.id, elapsed, goal });
        }
        const nextTimes = {};
        for (const entry of collected) {
          nextTimes[entry.scaleId] = {
            ...(task.times?.[entry.scaleId] || {}),
            elapsed: entry.elapsed,
            goal: entry.goal,
          };
        }
        task.times = nextTimes;
      }

      task.name = newName;
      task.isHabit = newIsHabit;
      await app.store.saveTask(task);
      renderTasks();
      app.render.timeScales?.();
      closeModal("modal");
    },
    onOpen: () => {
      attachDurationInputGuards(document.getElementById("modal-body"));
      document.getElementById("modal-isHabit")?.addEventListener("change", (e) => {
        const habit = e.target.checked;
        const habitView = document.getElementById("habit-view");
        const standardView = document.getElementById("standard-view");
        if (habitView) habitView.style.display = habit ? "block" : "none";
        if (standardView) standardView.style.display = habit ? "none" : "block";
      });
      document.getElementById("delete-button")?.addEventListener("click", async () => {
        if (confirm(`Are you sure you want to delete "${task.name}"`)) {
          delete app.store.getState().tasks[id];
        }
        // Persist the current task map either way so a declined delete still
        // leaves the task saved under the v2 keys.
        await app.store.saveAll({ tasks: tasksMap() });
        app.render.timeScales?.();
        renderTasks();
        app.render.agenda?.();
        closeModal("modal");
      });
      document.getElementById("move-up-button")?.addEventListener("click", async () => {
        await moveTaskUp(id);
        closeModal("modal");
      });
    },
  });
}

export async function moveTaskUp(id) {
  const tasks = sortedTasks();
  const index = tasks.findIndex((t) => t.id === id);
  if (index <= 0) return;
  const current = tasks[index];
  const previous = tasks[index - 1];
  const tmp = Number(current.order) || 0;
  current.order = Number(previous.order) || 0;
  previous.order = tmp;
  await app.store.saveTask(current);
  await app.store.saveTask(previous);
  renderTasks();
}

export async function deleteTask(id) {
  const task = tasksMap()[id];
  if (task && confirm(`Are you sure you want to delete "${task.name}"`)) {
    delete app.store.getState().tasks[id];
    await app.store.saveAll({ tasks: tasksMap() });
  }
  app.render.timeScales?.();
  renderTasks();
  app.render.agenda?.();
  closeModal("modal");
}

export function scheduleSubtaskCompletion(taskId, subtaskId) {
  const subtask = tasksMap()[taskId]?.subtasks?.[subtaskId];
  if (!subtask || !subtask.done) return;

  subtask.deleteTimeout = setTimeout(async () => {
    const current = tasksMap()[taskId]?.subtasks?.[subtaskId];
    if (!current || !current.done) return;
    current.deleteTimeout = null;
    if (current.cycle) {
      current.done = false;
      const deadline = current.deadline ? new Date(current.deadline) : new Date();
      deadline.setDate(deadline.getDate() + current.cycle);
      current.deadline = deadline.toISOString();
      await app.store.saveSubtask(taskId, current);
      renderTasks();
      app.render.focused?.();
      app.render.agenda?.();
    } else {
      await deleteSubtask(taskId, subtaskId);
    }
  }, 5000);
}

export async function toggleSubtask(taskId, subtaskId) {
  const task = tasksMap()[taskId];
  const subtask = task?.subtasks?.[subtaskId];
  if (!task || !subtask) return;
  subtask.done = !subtask.done;
  if (subtask.deleteTimeout) {
    clearTimeout(subtask.deleteTimeout);
    subtask.deleteTimeout = null;
  }
  if (subtask.done) {
    scheduleSubtaskCompletion(taskId, subtaskId);
  } else {
    await app.store.saveSubtask(taskId, subtask);
  }
  renderTasks();
  app.render.focused?.();
}

export async function deleteSubtask(taskId, subtaskId) {
  const task = tasksMap()[taskId];
  if (!task?.subtasks?.[subtaskId]) return;
  const subtask = task.subtasks[subtaskId];
  if (subtask.deleteTimeout) clearTimeout(subtask.deleteTimeout);
  delete task.subtasks[subtaskId];
  await app.store.saveTask(task);
  renderTasks();
  app.render.focused?.();
  app.render.agenda?.();
}

export async function createNewSubtask(taskId) {
  const task = tasksMap()[taskId];
  if (!task) return;
  task.subtasks = task.subtasks || {};
  const subtaskId = crypto.randomUUID();
  task.subtasks[subtaskId] = {
    id: subtaskId,
    name: "New subtask",
    done: false,
    deadline: null,
    cycle: null,
  };
  await openEditSubtaskModal(subtaskId, true, taskId);
}

export async function openEditSubtaskModal(subtaskId, creation = false, knownTaskId = null) {
  let taskId = knownTaskId;
  let task = taskId ? tasksMap()[taskId] : null;
  if (!task) {
    taskId = Object.keys(tasksMap()).find(
      (tid) => tasksMap()[tid].subtasks && tasksMap()[tid].subtasks[subtaskId],
    );
    if (!taskId) return;
    task = tasksMap()[taskId];
  }
  const subtask = task.subtasks[subtaskId];
  if (!subtask) return;

  const storedDeadline = subtask.deadline ? new Date(subtask.deadline) : null;
  const deadlineDisplay = storedDeadline && Number.isFinite(storedDeadline.getTime())
    ? formatDateDDMMYYYY(new Date(
      storedDeadline.getUTCFullYear(),
      storedDeadline.getUTCMonth(),
      storedDeadline.getUTCDate(),
    ))
    : "";

  const bodyHtml = `
    <div class="form-group">
      <label for="modal-subtaskName">Subtask Name <span style="color:red">*</span></label>
      <input type="text" id="modal-subtaskName" value="${escapeHtml(subtask.name)}">
    </div>
    <div class="form-group">
      <label for="modal-subtaskDescription">Description</label>
      <textarea id="modal-subtaskDescription" rows="7" resize="vertical">${escapeHtml(subtask.description || "")}</textarea>
    </div>
    <div class="form-group">
      <label for="modal-subtaskDeadline">Deadline</label>
      ${dateInputHtml({ id: "modal-subtaskDeadline", value: deadlineDisplay, ariaLabel: "Deadline (DD/MM/YYYY)" })}
    </div>
    <div class="form-group">
      <label>Cycle</label>
      <label><input type="checkbox" id="modal-subtaskCycle" ${subtask.cycle ? "checked" : ""}> Repeating subtask</label>
      <label id="modal-subtaskCycleLabel" style="${subtask.cycle ? "" : "display: none;"}">Repeat every <input type="number" id="modal-subtaskCycleDays" value="${subtask.cycle || 1}" min="1" style="width:60px;"> days</label>
    </div>
    <div class="form-group">
      <label>Study</label>
      <label><input type="checkbox" id="modal-subtaskStudy" ${subtask.study ? "checked" : ""}> Need to study</label>
    </div>
    <div class="form-group" id="modal-studyDaysContainer" style="display: none; background: #f9f9f9; padding: 10px; border-radius: 5px;"></div>
    <div class="form-group" id="warning-field-modal" style="display:none;">
      <p style="color: red;" id="warning-modal"></p>
    </div>`;

  const renderStudyDays = () => {
    const container = document.getElementById("modal-studyDaysContainer");
    const studyChecked = document.getElementById("modal-subtaskStudy")?.checked;
    if (!container) return;
    if (!studyChecked) {
      container.style.display = "none";
      container.innerHTML = "";
      return;
    }
    container.style.display = "";
    const deadlineValue = String(document.getElementById("modal-subtaskDeadline")?.value || "").trim();
    if (!deadlineValue) {
      container.innerHTML = "<p style='color: #666; font-size: 0.9em;'>Please set a deadline to schedule study days.</p>";
      return;
    }
    const deadline = parseDateInput(deadlineValue);
    if (!deadline) {
      container.innerHTML = "<p style='color: #666; font-size: 0.9em;'>Please enter a valid deadline (DD/MM/YYYY) to schedule study days.</p>";
      return;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((deadline.getTime() - today.getTime()) / 86400000);
    if (diffDays <= 0) {
      container.innerHTML = "<p style='color: #666; font-size: 0.9em;'>Deadline is too soon to schedule upcoming study days.</p>";
      return;
    }
    const recommended = new Set();
    let current = 0;
    let interval = 1;
    while (current < diffDays) {
      recommended.add(current);
      current += interval;
      interval *= 2;
    }
    if (diffDays > 1) recommended.add(diffDays - 1);
    if (diffDays > 2) recommended.add(diffDays - 2);

    const existing = Array.isArray(subtask.studyDays) ? subtask.studyDays : [];
    let html = `<label style="font-size: 0.9em; margin-bottom: 5px; display: block;">Select study days (Spaced Repetition Schedule):</label><div class="study-days-list" style="max-height: 120px; overflow-y: auto; display: flex; flex-direction: column; gap: 5px;">`;
    for (let i = 0; i < diffDays; i++) {
      const date = new Date(today);
      date.setDate(date.getDate() + i);
      const dateStr = getLocalYYYYMMDD(date);
      const existingEntry = existing.find((entry) => entry.date === dateStr);
      const isCompleted = existingEntry ? !!existingEntry.completed : false;
      let checked;
      if (existingEntry) checked = true;
      else if (existing.length > 0) checked = false;
      else checked = recommended.has(i);
      html += `<div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 2px;">
        <label style="font-size: 0.9em; margin: 0; cursor: pointer; ${isCompleted ? "text-decoration: line-through; opacity: 0.6;" : ""}">
          <input type="checkbox" class="study-day-cb" value="${dateStr}" data-completed="${isCompleted}" ${checked ? "checked" : ""}>
          <span class="study-date-text">${date.toLocaleDateString("en-GB")} ${i === 0 ? "(Today)" : ""} ${isCompleted ? " (Done)" : ""}</span>
        </label>
        ${isCompleted ? `<span class="study-undo" style="cursor: pointer; color: #1976d2; font-size: 0.85em; padding: 2px 5px;">Undo</span>` : ""}
      </div>`;
    }
    html += "</div>";
    container.innerHTML = html;
    container.querySelectorAll(".study-undo").forEach((btn) => {
      btn.addEventListener("click", () => {
        const label = btn.parentElement?.querySelector("label");
        const cb = btn.parentElement?.querySelector(".study-day-cb");
        const textSpan = btn.parentElement?.querySelector(".study-date-text");
        if (label) {
          label.style.textDecoration = "none";
          label.style.opacity = "1";
        }
        if (cb) cb.setAttribute("data-completed", "false");
        if (textSpan) textSpan.textContent = textSpan.textContent.replace(" (Done)", "");
        btn.style.display = "none";
      });
    });
  };

  showModal({
    title: creation ? "Create Subtask" : "Edit Subtask",
    bodyHtml,
    submitLabel: creation ? "Create" : "Save Changes",
    enterClassName: "mgr-modal-enter",
    onSubmit: async () => {
      const name = document.getElementById("modal-subtaskName").value;
      const description = document.getElementById("modal-subtaskDescription").value;
      const deadlineValue = String(document.getElementById("modal-subtaskDeadline").value || "").trim();
      const deadlineDate = deadlineValue ? parseDateInput(deadlineValue) : null;
      const cycleChecked = document.getElementById("modal-subtaskCycle").checked;
      const cycleDays = parseInt(document.getElementById("modal-subtaskCycleDays").value, 10);
      const studyChecked = document.getElementById("modal-subtaskStudy").checked;

      const warningField = document.getElementById("warning-field-modal");
      const warning = document.getElementById("warning-modal");
      const showWarning = (text) => {
        if (warning) warning.textContent = text;
        if (warningField) warningField.style.display = "";
      };

      if (deadlineValue && !deadlineDate) {
        showWarning("Please enter the deadline in DD/MM/YYYY format.");
        return;
      }
      if (cycleChecked && !deadlineDate) {
        showWarning("Deadline is required for repeating subtasks.");
        return;
      }

      let newStudyDays = [];
      if (studyChecked && deadlineDate) {
        newStudyDays = [...document.querySelectorAll(".study-day-cb")]
          .filter((cb) => cb.checked)
          .map((cb) => ({ date: cb.value, completed: cb.getAttribute("data-completed") === "true" }))
          .sort((a, b) => a.date.localeCompare(b.date));
      }

      subtask.name = name;
      subtask.description = description;
      subtask.deadline = deadlineDate
        ? new Date(Date.UTC(
          deadlineDate.getFullYear(),
          deadlineDate.getMonth(),
          deadlineDate.getDate(),
        )).toISOString()
        : null;
      subtask.cycle = cycleChecked ? (Number.isNaN(cycleDays) ? 1 : cycleDays) : null;
      subtask.study = studyChecked;
      subtask.studyDays = studyChecked ? newStudyDays : null;
      await app.store.saveSubtask(taskId, subtask);
      renderTasks();
      app.render.focused?.();
      app.render.agenda?.();
      closeModal("modal");
    },
    onOpen: () => {
      attachDateInput(document.getElementById("modal-subtaskDeadline"));
      document.getElementById("modal-subtaskCycle")?.addEventListener("change", (e) => {
        const label = document.getElementById("modal-subtaskCycleLabel");
        if (label) label.style.display = e.target.checked ? "" : "none";
      });
      document.getElementById("modal-subtaskStudy")?.addEventListener("change", renderStudyDays);
      document.getElementById("modal-subtaskDeadline")?.addEventListener("change", renderStudyDays);
      if (subtask.study) renderStudyDays();
    },
  });
}

export async function markStudied(taskId, subtaskId, dateStr) {
  const subtask = tasksMap()[taskId]?.subtasks?.[subtaskId];
  if (!subtask || !Array.isArray(subtask.studyDays)) return;
  const entry = subtask.studyDays.find((sd) => sd.date === dateStr);
  if (!entry) return;
  entry.completed = true;
  await app.store.saveSubtask(taskId, subtask);
  renderTasks();
  app.render.focused?.();
}

/** Delegated click handling for the task list container. */
export function initTaskList() {
  const container = document.getElementById("root-tasks");
  container?.addEventListener("click", async (event) => {
    const target = event.target;
    const actionEl = target.closest?.("[data-action]");
    const card = target.closest?.(".task[data-task-id]");
    const taskId = card?.dataset?.taskId;

    if (actionEl?.dataset?.action === "create-task") {
      await createNewTask();
      return;
    }
    if (!taskId) return;

    const action = actionEl?.dataset?.action;
    if (action === "new-subtask") {
      event.stopPropagation?.();
      await createNewSubtask(taskId);
      return;
    }
    if (action === "snap") {
      event.stopPropagation?.();
      await snapSession(taskId);
      return;
    }
    if (action === "open") {
      event.stopPropagation?.();
      await app.actions.openFocusedTask?.(taskId);
      return;
    }
    if (action === "edit") {
      event.stopPropagation?.();
      await openEditTask(taskId, false);
      return;
    }
    if (target.closest?.(".task-progress-row")) {
      event.stopPropagation?.();
      const { toggleProgressGroup } = await import("../progress-morph.js");
      toggleProgressGroup(target.closest(".task-progress-row"));
      return;
    }
    if (target.closest?.(".subtask-area")) return;
    await toggleTask(taskId);
  });
}

export { normalizeSubtasks };
