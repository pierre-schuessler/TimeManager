// Entry point: boots Firebase + auth + store, wires the header buttons
// and the store's change notifications to the views, resumes any running
// task (crediting the away gap), and hides the loading overlay.

import { app, tasksMap, scalesMap } from "./ui/context.js";
import {
  initFirebase,
  getFirebaseStats,
  subscribeFirebaseStats,
  resetFirebaseStats,
} from "./io/firebase.js";
import { initDebugView, syncDebugView } from "./ui/debug.js";
import { initTheme, getActiveTheme, applyTheme, openSettingsPanel } from "./ui/theme.js";
import { themesEqual } from "./core/theme.js";
import { createAuthService } from "./io/auth.js";
import { createStore } from "./io/store.js";
import { createFriendsService } from "./io/friends.js";
import { renderHeader, showGiveUpReminder } from "./ui/header.js";
import { openFriends, handleFriendLink } from "./ui/friends.js";
import { renderTasks, updateTasksRender, initTaskList } from "./ui/tasks.js";
import { renderTimeScales, updateTimeScalesRender, toggleDetails, initTimeScales } from "./ui/scales.js";
import { renderAgenda, initAgenda, updateAgendaRender } from "./ui/agenda.js";
import { renderFocusedTask, openFocusedTask, closeFocusedTask, initFocusedView } from "./ui/focused.js";
import { initObjectives, renderObjectivesHosts } from "./ui/objectives.js";
import { scheduleObjectivesPromo } from "./ui/whats-new.js";
import { openSignup, openLogin } from "./ui/auth-modals.js";
import { openHelp } from "./ui/help.js";
import { showModal, closeModal, initModalChrome, hideLoading } from "./ui/modal.js";
import {
  initTimer,
  resumeRunningTask,
  resetTimerSession,
  resetRunningTimerBaseline,
  isTimerSessionActive,
  toggleTask,
} from "./timer.js";
import { initFocusBar } from "./ui/focus.js";
import { ring } from "./audio.js";
import { getGiveUpEvents } from "./core/stats.js";

function renderAll() {
  renderHeader();
  renderTasks();
  renderTimeScales();
  renderAgenda();
  renderObjectivesHosts();
  if (app.focusedTaskId) renderFocusedTask();
}

async function resetTimes() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const scales = scalesMap();
  for (const scale of Object.values(scales)) scale.start = today.toISOString();

  let runningTask = null;
  for (const task of Object.values(tasksMap())) {
    for (const time of Object.values(task.times || {})) {
      time.elapsed = 0;
      time.sessions = 0;
    }
    if (task.running) runningTask = task;
  }

  if (runningTask) {
    resetRunningTimerBaseline(runningTask, { resetAgendaAnchor: true });
  } else {
    resetTimerSession();
  }

  await app.store.saveAll({ timeScales: scales, tasks: tasksMap() });
  renderTasks();
  renderTimeScales();
  renderAgenda();
}

async function giveUp() {
  const store = app.store;
  if (!store.getState().statistics) await store.ensureSection("statistics");
  const stats = store.getState().statistics || {};
  const totalGiveUps = getGiveUpEvents(stats).length;
  const totalText = totalGiveUps === 1 ? "1 time" : `${totalGiveUps} times`;

  showModal({
    title: "Give up?",
    bodyHtml: `
      <div>
        ${totalGiveUps === 0 ? "" : `<p style="margin-top: 0; font-size: 0.95em; color: #d9534f;">Warning: You have already given up ${totalText}.</p>`}
        <p style="margin-top: 0; font-size: 0.95em;">
          On May 17, 2014, Admiral McRaven gave a speech at the University of Texas at Austin, where he shared 10 lessons he learned from Navy SEAL training. The last one is the most important.
        </p>
        <p style="margin-top: 0; font-size: 0.95em;">
          "Finally, in SEAL training there is a bell. A brass bell that hangs in the center of the compound for all the students to see. All you have to do to quit is ring the bell, ring the bell, and you no longer have to wake up at five o'clock ring the bell and you no longer have to be in the freezing cold swims. Ring the bell and you no longer have to do the runs, the obstacle course, the PT, and you no longer have to endure the hardships of training. All you have to do is ring the bell to get out. If you want to change the world, don't ever, ever ring the bell."
        </p>
        <p style="margin-top: 0; font-size: 0.95em;">
          Here is that very bell. You can ring it at any time, and you won't have to work on your tasks anymore.
        </p>
        <p style="margin-top: 0; font-size: 0.95em;">
          But remember, this action cannot be undone. You must make that choice now.
        </p>
        <div style="align-items: center; display: flex; flex-direction: column; margin-top: 20px;">
          <input type="text" autocomplete="off" id="give-up-confirmation" placeholder="Type 'I give up' to confirm" style="border: 1px solid red; color: red; font-weight: bold; width: 100%; padding: 8px; margin-top: 10px; box-sizing: border-box; margin-bottom: 10px; text-align: center;" />
          <button class="btn btn-primary" id="btn-give-up-bell" style="width: 100%; background-color: red;">🔔</button>
        </div>
      </div>`,
    submitLabel: "",
    onSubmit: null,
  });

  const submit = document.getElementById("btn-submit");
  if (submit) submit.style.display = "none";

  const bell = document.getElementById("btn-give-up-bell");
  if (bell) {
    bell.onclick = async () => {
      const input = document.getElementById("give-up-confirmation");
      if (input && input.value.trim().toLowerCase() === "i give up") {
        const statId = crypto.randomUUID();
        const statistics = { ...(store.getState().statistics || {}) };
        statistics[statId] = {
          id: statId,
          scaleId: null,
          name: "User Gave Up",
          timeWorked: 0,
          goal: 0,
          duration: 0,
          start: new Date().toISOString(),
          tasks: [],
        };
        const running = Object.values(tasksMap()).find((t) => t.running);
        if (running) await toggleTask(running.id);
        ring();
        await store.saveAll({ statistics });
        showGiveUpReminder();
        closeModal("modal");
      } else if (input) {
        input.style.animation = "shake 0.3s";
        setTimeout(() => { input.style.animation = ""; }, 300);
      }
    };
  }
}

let bootstrapped = false;

function markAppReady() {
  document.documentElement?.classList?.add("app-ready");
}

function syncThemeFromStore() {
  const stored = app.store?.getSection("theme");
  if (!stored) return;
  if (themesEqual(getActiveTheme(), stored)) return;
  applyTheme(stored, { persist: false });
}

async function handleSession(user) {
  syncDebugView(user);
  // Drop any session tied to the previous user/local data before switching.
  resetTimerSession();
  // Friends activation is independent of the store; start it alongside the
  // store's listener-backed activation so both settle in parallel.
  const friendsReady = app.friends?.activate(user);
  await app.store.activate(user);
  syncThemeFromStore();
  await app.store.ensureSection("statistics");
  await friendsReady;
  renderAll();
  const running = Object.values(tasksMap()).find((t) => t.running);
  if (running) {
    await resumeRunningTask(running);
    app.render.updateTasks?.();
    app.render.updateTimeScales?.();
    app.render.updateAgenda?.();
  }
  showGiveUpReminder();
  if (!bootstrapped) {
    bootstrapped = true;
    markAppReady();
    hideLoading();
    // One-time announcement for the objectives update (records itself seen
    // in the synced settings section, so it shows exactly once). Deferred
    // briefly so it doesn't compete with first paint / the time alert.
    scheduleObjectivesPromo();
  }
  try {
    await handleFriendLink();
  } catch (error) {
    console.error("friend link handling failed:", error);
  }
}

async function boot() {
  initTheme();
  const sdk = initFirebase();
  initDebugView({
    getStats: getFirebaseStats,
    subscribeStats: subscribeFirebaseStats,
    resetStats: resetFirebaseStats,
  });
  const store = createStore({ storage: window.localStorage, sdk });
  app.store = store;
  app.friends = createFriendsService({ sdk });

  const auth = createAuthService({
    sdk,
    onSignedUp: async (user) => {
      try {
        await store.migrateAndWipe(user);
      } catch (error) {
        // Migration failed before any wipe: keep local data and stay
        // signed out, so the user can retry instead of losing data.
        try { await auth.logOut(); } catch {}
        throw error;
      }
    },
  });
  app.auth = auth;

  app.render.tasks = renderTasks;
  app.render.timeScales = renderTimeScales;
  app.render.agenda = renderAgenda;
  app.render.updateTasks = updateTasksRender;
  app.render.updateTimeScales = updateTimeScalesRender;
  app.render.updateAgenda = updateAgendaRender;
  app.render.focused = renderFocusedTask;
  app.actions.openFocusedTask = openFocusedTask;
  app.actions.closeFocusedTask = closeFocusedTask;
  app.actions.openSignup = openSignup;
  app.actions.openLogin = openLogin;
  app.actions.openSettings = openSettingsPanel;

  const renderEverything = () => {
    renderTasks();
    renderTimeScales();
    renderAgenda();
    if (app.focusedTaskId) renderFocusedTask();
  };

  store.onChange((_state, meta) => {
    const source = meta?.source;
    // Follow the active backend's theme (local when signed out, Firebase when
    // signed in/live-updated) without writing it back.
    syncThemeFromStore();
    if (!bootstrapped) return;
    // Local writes are followed by targeted renders in their own handlers
    // (and incremental updates on each timer tick). Rebuilding every view
    // here would replace the DOM every second, flickering and restarting
    // progress animations.
    if (source === "local" || source === "stage") return;
    // Page start / login / logout / migration: a full pass is appropriate.
    if (meta?.source === "session" || meta?.source === "migrate") {
      renderEverything();
      return;
    }
    if (meta?.source === "remote") {
      const structural = meta.structural || {};
      const remoteRunning = Object.values(tasksMap()).find((task) => task?.running) || null;
      // A task started or stopped on another device must also start/stop the
      // local timer session (in memory only; no writes happen until stop).
      if (remoteRunning) {
        if (!isTimerSessionActive(remoteRunning)) {
          resumeRunningTask(remoteRunning)
            .then(() => {
              app.render.updateTasks?.();
              app.render.updateTimeScales?.();
              app.render.updateAgenda?.();
            })
            .catch((error) => console.error("remote timer resume failed:", error));
        }
      } else if (isTimerSessionActive()) {
        resetTimerSession();
      }
      const anyRunning = Boolean(remoteRunning);
      document.body.classList.toggle("active", anyRunning);
      // Only rebuild a view when its structure actually changed
      // (new/removed/renamed/edited tasks or scales); otherwise patch values.
      if (structural.tasks) renderTasks();
      else updateTasksRender();
      if (structural.timeScales) renderTimeScales();
      else updateTimeScalesRender();
      if (structural.events || structural.tasks || structural.timeScales) renderAgenda();
      else updateAgendaRender();
      return;
    }
    renderEverything();
  });

  initModalChrome();
  initTaskList();
  initTimeScales();
  initAgenda();
  initFocusedView();
  initObjectives();
  initTimer();
  initFocusBar();

  document.getElementById("toggle-details-button")?.addEventListener("click", () => toggleDetails());
  document.getElementById("btn-friends")?.addEventListener("click", () => openFriends());
  app.actions.openFriends = openFriends;
  document.getElementById("btn-help")?.addEventListener("click", () => openHelp());
  document.getElementById("btn-open-login")?.addEventListener("click", () => openLogin());
  document.getElementById("btn-give-up")?.addEventListener("click", () => giveUp());
  document.getElementById("btn-reset")?.addEventListener("click", () => {
    showModal({
      title: "Reset all work time?",
      bodyHtml: `<p style="margin-top: 0;">Are you sure you want to reset all work time to 0 and start all time scales today? This action cannot be undone.</p>`,
      submitLabel: "Reset",
      onSubmit: async () => {
        await resetTimes();
        closeModal("modal");
      },
    });
  });

  auth.onSession((user) => {
    handleSession(user).catch((error) => {
      console.error("session handling failed:", error);
      if (!bootstrapped) {
        bootstrapped = true;
        markAppReady();
        hideLoading();
      }
    });
  });
}

if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  const serviceWorker = navigator.serviceWorker;
  const serviceWorkerUrl = new URL("../service-worker.js", import.meta.url);
  const appScope = new URL("../", import.meta.url);
  const hadController = Boolean(serviceWorker.controller);
  serviceWorker.register(serviceWorkerUrl, {
    scope: appScope.pathname,
    updateViaCache: "none",
  }).catch((error) => {
    console.error("Service worker registration failed:", error);
  });
  if (hadController) {
    let reloadedForUpdate = false;
    serviceWorker.addEventListener?.("controllerchange", () => {
      if (reloadedForUpdate) return;
      reloadedForUpdate = true;
      location.reload();
    });
  }
}

boot().catch((error) => {
  console.error("boot failed:", error);
  markAppReady();
  hideLoading();
});
