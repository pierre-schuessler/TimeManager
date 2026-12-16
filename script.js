import { expandedProgressGroups, hoverOnlyProgressGroups, taskProgressGroupKey, timeScaleProgressGroupKey,
  updateProgressIndicator, attachProgressHover, setAllProgressItemsExpanded, flyProgress, ease } from "./progress-morph.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-analytics.js"; 
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import { getDatabase, ref, set, get, child, onValue, update as firebaseUpdate, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-database.js";

if ("serviceWorker" in navigator) {
  const serviceWorkerUrl = new URL("./service-worker.js", import.meta.url);
  const appScope = new URL("./", import.meta.url);
  navigator.serviceWorker.register(serviceWorkerUrl, { scope: appScope.pathname })
    .catch((error) => console.error("Service worker registration failed:", error));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

const Tooltip = {
  el: null,
  init() {
    if (!this.el) {
      this.el = document.createElement("div");
      this.el.id = "shared-tooltip";
      this.el.style.position = "fixed";
      this.el.style.pointerEvents = "none";
      this.el.style.zIndex = "99999";
      this.el.style.background = "#fff";
      this.el.style.border = "1px solid #ccc";
      this.el.style.boxShadow = "0 4px 15px rgba(0,0,0,0.2)";
      this.el.style.width = "280px";
      this.el.style.padding = "15px";
      this.el.style.borderRadius = "8px";
      this.el.style.color = "#333";
      this.el.style.textAlign = "left";
      this.el.style.opacity = "0";
      this.el.style.transition = "opacity 0.15s ease";
      document.body.appendChild(this.el);
    }
    return this.el;
  },
  show(content, event) {
    const tooltip = this.init();
    tooltip.innerHTML = content;
    tooltip.style.opacity = "1";
    this.move(event);
  },
  move(event) {
    if (!this.el || this.el.style.opacity === "0") return;
    const tooltipWidth = this.el.offsetWidth || 310;
    const tooltipHeight = this.el.offsetHeight || 150;
    let x = event.clientX - (tooltipWidth / 2);
    let y = event.clientY - tooltipHeight - 15;

    if (x < 10) x = 10;
    if (x + tooltipWidth > window.innerWidth - 10) x = window.innerWidth - tooltipWidth - 10;
    if (y < 10) y = event.clientY + 20;

    this.el.style.left = x + "px";
    this.el.style.top = y + "px";
  },
  hide() {
    if (this.el) this.el.style.opacity = "0";
  },
  bind(element, contentGenerator) {
    element.addEventListener("mouseenter", (e) => {
      if (typeof isEditingAgenda !== 'undefined' && isEditingAgenda) { this.hide(); return; }
      const content = typeof contentGenerator === 'function' ? contentGenerator(element) : contentGenerator;
      if (content) this.show(content, e);
    });
    element.addEventListener("mousemove", (e) => {
      if (typeof isEditingAgenda !== 'undefined' && isEditingAgenda) { this.hide(); return; }
      this.move(e);
    });
    element.addEventListener("mouseleave", () => this.hide());
  }
};
window.Tooltip = Tooltip;


let firebaseUpdateWarningVisible = false;

function showFirebaseUpdateWarning(type) {
  if (firebaseUpdateWarningVisible) return;
  firebaseUpdateWarningVisible = true;
  if (type === "update-timeout") {
    document.getElementById("modal-title").innerText = "Update failed";
    document.getElementById("modal-body").innerHTML = `<p>It seems that we couldn't reach the database.</p><p>Please check your internet connection.</p><p>This window should automatically close when your connection is restored. If it doesn't, you can reload the page to try again.</p>`;
  } else if (type === "update-failed") {
    document.getElementById("modal-title").innerText = "Update failed";
    document.getElementById("modal-body").innerHTML = `<p>We couldn't save your changes to the database.</p><p>Please check your connection and reload the page before trying again.</p>`;
  } else if (type === "out-of-sync") {
    document.getElementById("modal-title").innerText = "You are out of sync with the database";
    document.getElementById("modal-body").innerHTML = `<p>It seems you have been disconnected from the database for a while. To prevent data loss, you will need to reload the page and try again.</p><p>Please be aware that your last change was not saved.</p>`;
  }
  document.getElementById("btn-submit").innerText = "Reload";
  document.getElementById("modal-cancel").style.display = "none";
  document.querySelector(".close-btn").style.display = "none";
  document.getElementById("btn-submit").onclick = function() { location.reload() };
  openModal("modal");
}

function clearFirebaseUpdateWarning() {
  if (!firebaseUpdateWarningVisible) return;

  firebaseUpdateWarningVisible = false;
  closeModal("modal");

  showLoading();
  setTimeout(() => {
    hideLoading();
  }, 500);
}

const update = (reference, data, timeoutMs = 1500) => {
  const sendUpdate = firebaseUpdate(reference, data);
  let timedOut = false;
  let timeoutId;

  sendUpdate.then(() => {
    if (timedOut) clearFirebaseUpdateWarning();
  }, () => {}).finally(() => clearTimeout(timeoutId));

  const timeout = new Promise((_, reject) =>
    timeoutId = setTimeout(() => {
      timedOut = true;
      reject(new Error("Update timed out"));
    }, timeoutMs)
  );

  return Promise.race([sendUpdate, timeout])
    .catch((error) => {
      if (error.message === "Update timed out") {
        showFirebaseUpdateWarning("update-timeout");
      } else {
        console.error("Firebase update failed:", error);
        showFirebaseUpdateWarning("update-failed");
      }
      throw error;
    });
};

const firebaseConfig = {
  apiKey: "AIzaSyCJNvK9FJ06goVNdwXkzFViiqSdoeQSZ3Y",
  authDomain: "task-timer-5707f.firebaseapp.com",
  databaseURL: "https://task-timer-5707f-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "task-timer-5707f",
  storageBucket: "task-timer-5707f.firebasestorage.app",
  messagingSenderId: "92789344543",
  appId: "1:92789344543:web:708c7e15e3353e8f7a882a",
  measurementId: "G-0Z2XZ4R834"
};

const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const auth = getAuth(app);
const db = getDatabase(app);

let hasSyncedWithFirebase = false;
let hasCompletedInitialLoad = false;
let hasEvaluatedInitialTimeAlert = false;

const GIVE_UP_LOCKOUT_MS = 7 * 24 * 60 * 60 * 1000;
let giveUpLockoutInterval = null;
let focusedTaskId = null;
let focusedTaskClosing = false;
let focusedViewAnimating = false;
let focusedViewAnimationVersion = 0;
let focusedCardResizeObserver = null;

let state = {
  tasks: {},
  timeScales: {},
  agenda: {},
  statistics: {}
};

function normalizeSubtasks(rawSubtasks) {
  if (!rawSubtasks) return {};
  const normalize = (subtask, id) => {
    if (!subtask || typeof subtask !== 'object') return null;
    const normalized = { ...subtask, id: subtask.id || id };
    delete normalized.deleteAt;
    delete normalized.deleteTimeout;
    if (normalized.done) normalized.done = false;
    return normalized;
  };

  if (Array.isArray(rawSubtasks)) {
    const map = {};
    rawSubtasks.forEach((sub, idx) => {
      const normalized = normalize(sub, String(idx));
      if (normalized) map[normalized.id] = normalized;
    });
    return map;
  }
  if (typeof rawSubtasks === 'object') {
    const map = {};
    Object.entries(rawSubtasks).forEach(([id, sub]) => {
      const normalized = normalize(sub, id);
      if (normalized) map[normalized.id] = normalized;
    });
    return map;
  }
  return {};
}

function scheduleSubtaskCompletion(taskId, subtaskId) {
  const subtask = state.tasks[taskId]?.subtasks?.[subtaskId];
  if (!subtask || !subtask.done) return;

  subtask.deleteTimeout = setTimeout(() => {
    const currentSubtask = state.tasks[taskId]?.subtasks?.[subtaskId];
    if (!currentSubtask || !currentSubtask.done) return;

    currentSubtask.deleteTimeout = null;
    if (currentSubtask.cycle) {
      currentSubtask.done = false;
      let currentDeadline = currentSubtask.deadline ? new Date(currentSubtask.deadline) : new Date();
      currentDeadline.setDate(currentDeadline.getDate() + currentSubtask.cycle);
      currentSubtask.deadline = currentDeadline.toISOString();

      if (auth.currentUser) {
        isSavingLocally = true;
        update(ref(db, `users/${auth.currentUser.uid}/tasks/${taskId}/subtasks/${subtaskId}`), {
          done: false,
          deadline: currentSubtask.deadline
        });
        Save(false);
      } else {
        Save(true);
      }
      RenderTasks();
    } else {
      deleteSubtask(taskId, subtaskId);
    }
  }, 5000);
}

function getTimerBaseline(task) {
  const baseline = JSON.parse(JSON.stringify(
    auth.currentUser ? task.times || {} : task.timerBaseline || task.times || {}
  ));
  if (task.timerBaseline) return baseline;

  const sessionStartMs = Number(task.startedAt);
  const lastRecordedAt = Number(task.lastTimerUpdateAt);
  if (!task.running || !Number.isFinite(sessionStartMs) || !Number.isFinite(lastRecordedAt) || lastRecordedAt < sessionStartMs) {
    return baseline;
  }

  const sessionElapsed = (lastRecordedAt - sessionStartMs) / 1000;
  Object.values(baseline).forEach(time => {
    time.elapsed = Math.max(0, (Number(time.elapsed) || 0) - sessionElapsed);
  });
  return baseline;
}

function getAgendaRecordedAt(task, sessionStart) {
  const agendaRecordedAt = Number(task.agendaRecordedAt);
  if (Number.isFinite(agendaRecordedAt)) return agendaRecordedAt;

  const lastTimerUpdateAt = Number(task.lastTimerUpdateAt);
  return Number.isFinite(lastTimerUpdateAt) && lastTimerUpdateAt >= sessionStart
    ? lastTimerUpdateAt
    : sessionStart;
}

function getSafeIsoString(date) {
  return date.toISOString().split('.')[0] + 'Z';
}

function addCalendarDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function getCalendarDayStart(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

function getCalendarDurationEnd(start, durationDays) {
  return addCalendarDays(new Date(start), Number(durationDays) || 0).getTime();
}

function isRealProgressStat(stat) {
  return !!stat && typeof stat === 'object' && stat.name !== 'User Gave Up';
}

let hasPrunedLeadingZeroStats = false;

function getStatTotalWork(stat) {
  const taskWork = (stat.tasks || []).reduce((sum, task) => {
    const val = task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0;
    return sum + Math.max(0, val);
  }, 0);
  return Math.max(taskWork, Number(stat.timeWorked) || 0);
}

function hasRecordedScaleWork(scaleId) {
  return Object.values(state.statistics || {}).some(stat =>
    isRealProgressStat(stat) && stat.scaleId === scaleId && getStatTotalWork(stat) > 0
  );
}

function pruneLeadingZeroStats() {
  if (hasPrunedLeadingZeroStats) return false;
  hasPrunedLeadingZeroStats = true;

  const entries = Object.entries(state.statistics || {});
  const byScale = new Map();

  entries.forEach(([statId, stat]) => {
    if (!isRealProgressStat(stat) || !stat.scaleId) return;
    if (!byScale.has(stat.scaleId)) byScale.set(stat.scaleId, []);
    byScale.get(stat.scaleId).push([statId, stat]);
  });

  let removedAny = false;

  byScale.forEach((scaleEntries) => {
    scaleEntries.sort((a, b) => new Date(a[1].start) - new Date(b[1].start));

    const firstWorkIndex = scaleEntries.findIndex(([, stat]) => getStatTotalWork(stat) > 0);
    const cutoff = firstWorkIndex === -1 ? scaleEntries.length : firstWorkIndex;

    for (let i = 0; i < cutoff; i++) {
      const [statId] = scaleEntries[i];
      if (getStatTotalWork(state.statistics[statId]) === 0) {
        delete state.statistics[statId];
        removedAny = true;
      }
    }
  });

  return removedAny;
}

function getGiveUpEvents() {
  return Object.values(state.statistics || {})
    .filter(stat => stat && typeof stat === 'object' && stat.name === 'User Gave Up' && stat.start)
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime());
}

function formatGiveUpCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (minutes > 0 || hours > 0 || days > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);

  return parts.join(' ');
}

function clearGiveUpLockout() {
  const mainElement = document.querySelector('main');
  const overlay = document.getElementById('give-up-lockout-overlay');
  const giveUpButton = document.getElementById('btn-give-up');
  if (mainElement) mainElement.classList.remove('give-up-locked');
  if (overlay) {
    overlay.classList.remove('visible');
    setTimeout(() => overlay.remove(), 400);
  }
  if (giveUpButton) giveUpButton.disabled = false;
  if (giveUpLockoutInterval) {
    clearInterval(giveUpLockoutInterval);
    giveUpLockoutInterval = null;
  }
}

function showGiveUpReminder() {
  const giveUpEvents = getGiveUpEvents();
  if (giveUpEvents.length === 0) {
    clearGiveUpLockout();
    return;
  }
  
  const latestGiveUp = new Date(giveUpEvents[0].start).getTime();
  const remainingMs = latestGiveUp + GIVE_UP_LOCKOUT_MS - Date.now();

  if (remainingMs <= 0) {
    clearGiveUpLockout();
    return;
  }

  const giveUpButton = document.getElementById('btn-give-up');
  if (giveUpButton) giveUpButton.disabled = true;

  const mainElement = document.querySelector('main');
  if (!mainElement) return;

  let overlay = document.getElementById('give-up-lockout-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'give-up-lockout-overlay';
    overlay.className = 'give-up-lockout-overlay';
    document.body.appendChild(overlay);
  }

  const updateLockoutDisplay = () => {
    const currentGiveUpEvents = getGiveUpEvents();
    if (currentGiveUpEvents.length === 0) {
      clearGiveUpLockout();
      return;
    }

    const latest = new Date(currentGiveUpEvents[0].start).getTime();
    const nextRemainingMs = latest + GIVE_UP_LOCKOUT_MS - Date.now();
    if (nextRemainingMs <= 0) {
      clearGiveUpLockout();
      return;
    }

    if (focusedTaskId) closeFocusedTask(true);
    mainElement.classList.add('give-up-locked');
    overlay.innerHTML = `
      <div class="give-up-lockout-card">
        <div class="give-up-lockout-title">Rest now.</div>
        <div class="give-up-lockout-title">You can start working again in <span id="give-up-lockout-countdown">${formatGiveUpCountdown(nextRemainingMs)}</span></div>
        <div class="give-up-lockout-subtitle">You have given up ${currentGiveUpEvents.length} ${currentGiveUpEvents.length === 1 ? 'time' : 'times'}.</div>
      </div>
    `;
    requestAnimationFrame(() => overlay.classList.add('visible'));
  };

  updateLockoutDisplay();

  if (giveUpLockoutInterval) clearInterval(giveUpLockoutInterval);
  giveUpLockoutInterval = setInterval(() => {
    const currentGiveUpEvents = getGiveUpEvents();
    if (currentGiveUpEvents.length === 0) {
      clearGiveUpLockout();
      return;
    }

    const latest = new Date(currentGiveUpEvents[0].start).getTime();
    const nextRemainingMs = latest + GIVE_UP_LOCKOUT_MS - Date.now();
    const countdownEl = document.getElementById('give-up-lockout-countdown');
    if (countdownEl) {
      countdownEl.textContent = formatGiveUpCountdown(nextRemainingMs);
    }

    if (nextRemainingMs <= 0) {
      clearGiveUpLockout();
    }
  }, 1000);
}

onAuthStateChanged(auth, async (user) => {
  let openLoginButton = document.getElementById("btn-open-login")
  let migrateButton = document.getElementById("btn-migrate")
  document.getElementById("btn-help").classList.remove("btn-primary");
  
  if (user) {
    openLoginButton.textContent = "Log out"
    openLoginButton.setAttribute('title', 'Log out of your account')
    openLoginButton.setAttribute('onclick','Logout()')
    migrateButton.style.display = "";
    setupFirebaseListener()
  } else {
    openLoginButton.textContent = "Log in"
    openLoginButton.setAttribute('title', 'Log in or register an account')
    openLoginButton.setAttribute('onclick','openLogin()')
    migrateButton.style.display = "none";
  }
  
  await Load();

  let runningTask = Object.values(state.tasks).find(t => t.running);
  if (runningTask) {
    document.body.classList.add("active");
    startTime = runningTask.startedAt || new Date().getTime();
    startCounters = getTimerBaseline(runningTask);
    lastTime = getAgendaRecordedAt(runningTask, startTime);
    catchUpLocalAgenda();
    timerWorker.postMessage('start');
  } else {
    document.body.classList.remove("active");
  }

  RenderTasks();
  RenderTimeScales();
  RenderAgenda();
  hasCompletedInitialLoad = true;
  
  openLoginButton.style.display = "";
  hideLoading();
});

function Logout(){ signOut(auth); }

function openLogin(){
  document.getElementById("modal-title").innerText = "Log in or register";
  document.getElementById("modal-body").innerHTML = `
    <div class="form-group">
      <label>Email<span style="color:red">*</span></label>
      <input type="email" id="email-input" value="">
    </div>
    <div class="form-group">
      <label>Password<span style="color:red">*</span></label>
      <input type="password" id="password-input" value="">
    </div>
  `;

  document.getElementById("btn-submit").innerText = "Log in";
  document.getElementById("btn-submit").onclick = async function() {
    const email = document.getElementById("email-input").value;
    const password = document.getElementById("password-input").value;
    
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      closeModal("modal");
      return userCredential.user;
    } catch (error) {
      if (error.code === 'auth/user-not-found' || error.code === 'auth/invalid-credential') {
        try {
          const newUserCredential = await createUserWithEmailAndPassword(auth, email, password);
          closeModal("modal");
          return newUserCredential.user;
        } catch (creationError) {
          console.error("Error creating account:", creationError.message);
        }
      } else {
        console.error("Error during sign in:", error.message);
      }
    }
  }
  openModal("modal");
}

window.Logout = Logout;
window.openLogin = openLogin;

async function migrateToFirebase() {
  const user = auth.currentUser;
  if (!user) {
    console.log("Not connected to Firebase. Migration aborted.");
    return;
  }
  if (!window.confirm("Are you sure you want to migrate your local data to firebase? This will override anything stored on your account.")) return;

  try {
    const localTimeScales = localStorage.getItem("timeScales");
    const localTasks = localStorage.getItem("tasks");
    const localAgenda = localStorage.getItem("agenda");
    const localStatistics = localStorage.getItem("statistics");

    if (!localTimeScales && !localTasks && !localAgenda && !localStatistics) {
      console.log("No local storage data found to migrate.");
      return;
    }

    let loadedScales = localTimeScales ? JSON.parse(localTimeScales) : {};
    let loadedTasks = localTasks ? JSON.parse(localTasks) : {};
    
    Object.values(loadedTasks).forEach(task => {
      if (task.isHabit === undefined) task.isHabit = false;
      if (task.sessionDuration === undefined) task.sessionDuration = 1800;
      if (!task.times) task.times = {};
      Object.keys(loadedScales).forEach(scaleId => {
        if (!task.times[scaleId]) task.times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
        if (task.times[scaleId].sessions === undefined) task.times[scaleId].sessions = 0;
        if (task.times[scaleId].targetSessions === undefined) task.times[scaleId].targetSessions = 1;
      });
      task.subtasks = normalizeSubtasks(task.subtasks);
    });

    let loadedAgenda = localAgenda ? JSON.parse(localAgenda) : {};
    let loadedStatistics = localStatistics ? JSON.parse(localStatistics) : {};

    await set(ref(db, `users/${user.uid}`), {
      timeScales: loadedScales,
      tasks: loadedTasks,
      agenda: loadedAgenda,
      statistics: loadedStatistics
    });

    console.log("Successfully migrated local data to Firebase!");
    
    await Load()
    RenderTasks();
    RenderTimeScales();
    RenderAgenda();

  } catch (error) {
    console.error("Error migrating data to Firebase:", error);
  }
}

window.migrateToFirebase = migrateToFirebase;

let isSavingLocally = false;
function createDefaultTimeScales() {
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);
  const id = crypto.randomUUID();
  return {
    [id]: {
      id,
      name: "Daily",
      duration: 1,
      start: todayMidnight.toISOString()
    }
  };
}

function setupFirebaseListener() {
  const user = auth.currentUser;
  if (!user) return;

  const userRef = ref(db, `users/${user.uid}`);

  onValue(userRef, (snapshot) => {
    if (isSavingLocally) {
      isSavingLocally = false;
      hasSyncedWithFirebase = true;
    }

    if (!snapshot.exists()) {
      state.timeScales = createDefaultTimeScales();
      state.tasks = {};
      state.agenda = {};
      state.statistics = {};
      hasSyncedWithFirebase = true;

      isSavingLocally = true;
      set(userRef, {
        timeScales: state.timeScales,
        tasks: state.tasks,
        agenda: state.agenda,
        statistics: state.statistics
      }).catch((error) => {
        isSavingLocally = false;
        console.error("Failed to initialize new user data:", error);
      });

      RenderTasks();
      RenderTimeScales();
      RenderAgenda();
      return;
    }

    const fbData = snapshot.val();
    let wasRunning = Object.values(state.tasks).find(t => t.running);

    let needsTasksRender = true;
    let needsAgendaRender = true;

    const incomingTimeScales = fbData.timeScales && Object.keys(fbData.timeScales).length > 0
      ? fbData.timeScales
      : createDefaultTimeScales();
    let needsTimeScalesRender = JSON.stringify(state.timeScales) !== JSON.stringify(incomingTimeScales);
    state.timeScales = incomingTimeScales;

    let incomingTasks = fbData.tasks || {};
    Object.entries(incomingTasks).forEach(([taskId, task]) => {
      if (!task.id) task.id = taskId;
      if (task.isHabit === undefined) task.isHabit = false;
      if (task.sessionDuration === undefined) task.sessionDuration = 1800;
      if (!task.times) task.times = {};
      Object.keys(state.timeScales).forEach(scaleId => {
        if (!task.times[scaleId]) task.times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
        if (task.times[scaleId].sessions === undefined) task.times[scaleId].sessions = 0;
        if (task.times[scaleId].targetSessions === undefined) task.times[scaleId].targetSessions = 1;
      });

      const existingSubtasks = state.tasks[task.id]?.subtasks || {};
      const incomingNormalized = normalizeSubtasks(task.subtasks);

      Object.keys(incomingNormalized).forEach(subId => {
        if (existingSubtasks[subId]?.deleteTimeout) {
          incomingNormalized[subId].deleteTimeout = existingSubtasks[subId].deleteTimeout;
          incomingNormalized[subId].done = true;
        }
      });
      task.subtasks = incomingNormalized;
    });
    state.tasks = incomingTasks;

    state.agenda = fbData.agenda || {};
    state.statistics = fbData.statistics || {};

    showGiveUpReminder();

    let isRunningNow = Object.values(state.tasks).find(t => t.running);

    if (isRunningNow && (!wasRunning || wasRunning.id !== isRunningNow.id)) {
      document.body.classList.add("active");
      startTime = isRunningNow.startedAt || new Date().getTime();
      startCounters = getTimerBaseline(isRunningNow);
      lastTime = getAgendaRecordedAt(isRunningNow, startTime);
      catchUpLocalAgenda();
      timerWorker.postMessage('start');
    } else if (isRunningNow && wasRunning && wasRunning.id === isRunningNow.id) {
      catchUpLocalAgenda();
    } else if (!isRunningNow && wasRunning) {
      document.body.classList.remove("active");
      timerWorker.postMessage('stop');
    }

    if (needsTasksRender) RenderTasks();
    if (needsTimeScalesRender) RenderTimeScales();
    if (needsAgendaRender) RenderAgenda();
    hasSyncedWithFirebase = true;
  }, (error) => {
    console.error(error);
  });
}

async function Load() {
  const user = auth.currentUser;
  let rawData = {};

  if (user) {
    try {
      const dbRef = ref(db);
      const snapshot = await get(child(dbRef, `users/${user.uid}`));
      if (snapshot.exists()) {
        const fbData = snapshot.val();
        if (fbData.timeScales) rawData.timeScales = JSON.stringify(fbData.timeScales);
        if (fbData.tasks) rawData.tasks = JSON.stringify(fbData.tasks);
        if (fbData.agenda) rawData.agenda = JSON.stringify(fbData.agenda);
        if (fbData.statistics) rawData.statistics = JSON.stringify(fbData.statistics);
      }
    } catch (error) { console.error(error); }
  } else {
    rawData = {
      timeScales: localStorage.getItem("timeScales"),
      tasks: localStorage.getItem("tasks"),
      agenda: localStorage.getItem("agenda"),
      statistics: localStorage.getItem("statistics")
    };
  }

  let todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);

  state.timeScales = rawData.timeScales ? JSON.parse(rawData.timeScales) : {};
  if (Object.keys(state.timeScales).length === 0) {
    const id = crypto.randomUUID();
    state.timeScales[id] = { id: id, name: "Daily", duration: 1, start: todayMidnight.toISOString() };
  }

  state.tasks = rawData.tasks ? JSON.parse(rawData.tasks) : {};
  Object.entries(state.tasks).forEach(([taskId, task]) => {
    if (!task.id) task.id = taskId;
    if (task.isHabit === undefined) task.isHabit = false;
    if (task.sessionDuration === undefined) task.sessionDuration = 1800;
    if (!task.times) task.times = {};
    Object.keys(state.timeScales).forEach(scaleId => {
      if (!task.times[scaleId]) task.times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
      if (task.times[scaleId].sessions === undefined) task.times[scaleId].sessions = 0;
      if (task.times[scaleId].targetSessions === undefined) task.times[scaleId].targetSessions = 1;
    });
    task.subtasks = normalizeSubtasks(task.subtasks);
  });

  let rawAgenda = rawData.agenda ? JSON.parse(rawData.agenda) : {};
  state.agenda = {};
  Object.entries(rawAgenda).forEach(([iso, item]) => {
    let safeIso = iso.includes('.') ? iso.split('.')[0] + 'Z' : iso;
    item.iso = safeIso;
    state.agenda[safeIso] = item;
  });

  state.statistics = rawData.statistics ? JSON.parse(rawData.statistics) : {};
  if (pruneLeadingZeroStats()) {
    Save(true);
  }
  showGiveUpReminder();
}

async function Save(firebase = false) {
  let cleanTasks = {};
  Object.values(state.tasks).forEach(task => {
    let cleanSubtasks = {};
    Object.values(task.subtasks || {}).forEach(sub => {
      let { deleteTimeout, ...cleanSub } = sub;
      cleanSubtasks[sub.id] = { ...cleanSub, done: sub.deleteTimeout ? false : !!sub.done };
    });
    cleanTasks[task.id] = { ...task, running: !!task.running, subtasks: cleanSubtasks };
  });

  let cleanAgenda = {};
  Object.entries(state.agenda).forEach(([iso, item]) => {
    const hasData = item.busy || (item.tasksWorked && Object.keys(item.tasksWorked).length > 0);
    if (hasData) {
      cleanAgenda[iso] = item;
    }
  });
  state.agenda = cleanAgenda;

  const user = auth.currentUser;
  
  if (user && firebase) {
    if (!hasSyncedWithFirebase) {
      showFirebaseUpdateWarning("out-of-sync");
      return;
    };
    isSavingLocally = true; 
    const sendSave = set(ref(db, `users/${user.uid}`), {
      timeScales: state.timeScales,
      tasks: cleanTasks,
      agenda: state.agenda,
      statistics: state.statistics
    });
    let timedOut = false;
    let timeoutId;

    sendSave.then(() => {
      if (timedOut) clearFirebaseUpdateWarning();
    }, (error) => {
      if (timedOut) {
        isSavingLocally = false;
        console.error(error);
        showFirebaseUpdateWarning("update-failed");
      }
    }).finally(() => clearTimeout(timeoutId));

    const timeout = new Promise((_, reject) =>
      timeoutId = setTimeout(() => {
        timedOut = true;
        reject(new Error("Save timed out"));
      }, 1500)
    );

    try {
      await Promise.race([sendSave, timeout]);
    } catch (error) {
      if (error.message === "Save timed out") {
        showFirebaseUpdateWarning("update-timeout");
      } else {
        isSavingLocally = false;
        console.error(error);
        showFirebaseUpdateWarning("update-failed");
      }
    }
  } 
  
  if (!user) {
    localStorage.setItem("timeScales", JSON.stringify(state.timeScales));
    localStorage.setItem("tasks", JSON.stringify(cleanTasks));
    localStorage.setItem("agenda", JSON.stringify(state.agenda));
    localStorage.setItem("statistics", JSON.stringify(state.statistics));
  }
}

let dingQueue = [];
let isDinging = false;
function processDingQueue() {
  if (dingQueue.length === 0) { isDinging = false; return; }
  isDinging = true;
  const n = dingQueue.shift();
  for (let i = 0; i < n; i++) setTimeout(() => { new Audio('ding.mp3').play(); }, i * 300);
  setTimeout(processDingQueue, (n * 300) + 1500);
}
function ding(n){ dingQueue.push(n); if (!isDinging) processDingQueue(); }
function ring(){ new Audio('ring.mp3').play().catch(() => {}); }

function createNewTask(){
  let times = {}
  Object.keys(state.timeScales).forEach((scaleId)=>{
    times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 }
  });

  const newId = crypto.randomUUID();
  state.tasks[newId] = {
    id: newId,
    name: "New Task",
    isHabit: false,
    sessionDuration: 1800,
    times: times,
    running: false,
    subtasks: {},
    order: Object.keys(state.tasks).length
  };

  editTask(newId, true)
}

function catchUpLocalAgenda() {
  let task = Object.values(state.tasks).find(t => t.running);
  if (!task || !startTime) return;

  let now = new Date().getTime();
  let lastRecordedTime = Number(lastTime);
  if (!Number.isFinite(lastRecordedTime)) lastRecordedTime = startTime;
  lastRecordedTime = Math.max(startTime, Math.min(now, lastRecordedTime));
  let timeRemaining = now - lastRecordedTime;
  let timeMarker = now;

  while (timeRemaining > 0) {
    let markerDate = new Date(timeMarker);
    let minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
    let slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
    let slotStartTime = slotStart.getTime();
    
    let timeInThisSlot;
    if (timeMarker === slotStartTime) { timeMarker -= 1; continue; } 
    else { timeInThisSlot = Math.min(timeRemaining, timeMarker - slotStartTime); }
    
    let currentSlotIso = getSafeIsoString(slotStart);
    
    if (!state.agenda[currentSlotIso]) {
      state.agenda[currentSlotIso] = { iso: currentSlotIso, busy: false, tasksWorked: {} };
    }
    if (!state.agenda[currentSlotIso].tasksWorked) {
      state.agenda[currentSlotIso].tasksWorked = {};
    }
    
    let timeInThisSlotSeconds = timeInThisSlot / 1000;
    state.agenda[currentSlotIso].tasksWorked[task.id] = (state.agenda[currentSlotIso].tasksWorked[task.id] || 0) + timeInThisSlotSeconds;

    timeMarker -= timeInThisSlot;
    timeRemaining -= timeInThisSlot;
  }

  lastTime = now;
  task.agendaRecordedAt = now;
}

const timerWorker = new window.Worker('timerWorker.js');
let startTime; let startCounters; let lastTime; let deltaTime = 0;

timerWorker.onmessage = function(e) {
  if (e.data === 'tick') {
    let task = Object.values(state.tasks).find((t) => t.running === true);
    if (!task) { timerWorker.postMessage('stop'); return; }

    let now = new Date().getTime();
    let elapsedTime = (now - startTime) / 1000;
    task.lastTimerUpdateAt = now;
    task.agendaRecordedAt = now;
    const recordedAt = Number(lastTime);
    const safeLastTime = Number.isFinite(recordedAt)
      ? Math.max(startTime, Math.min(now, recordedAt))
      : startTime;
    deltaTime = now - safeLastTime;
    lastTime = now;
    
    let timeRemaining = deltaTime; 
    let timeMarker = now;
    const changedAgendaIsos = new Set();

    while (timeRemaining > 0) {
      let markerDate = new Date(timeMarker);
      let minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
      let slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
      let slotStartTime = slotStart.getTime();
      
      let timeInThisSlot;
      if (timeMarker === slotStartTime) { timeMarker -= 1; continue; } 
      else { timeInThisSlot = Math.min(timeRemaining, timeMarker - slotStartTime); }
      
      let currentSlotIso = getSafeIsoString(slotStart);
      
      if (!state.agenda[currentSlotIso]) {
        state.agenda[currentSlotIso] = { iso: currentSlotIso, busy: false, tasksWorked: {} };
      }
      if (!state.agenda[currentSlotIso].tasksWorked) {
        state.agenda[currentSlotIso].tasksWorked = {};
      }
      
      let timeInThisSlotSeconds = timeInThisSlot / 1000;
      state.agenda[currentSlotIso].tasksWorked[task.id] = (state.agenda[currentSlotIso].tasksWorked[task.id] || 0) + timeInThisSlotSeconds;
      changedAgendaIsos.add(currentSlotIso);

      timeMarker -= timeInThisSlot;
      timeRemaining -= timeInThisSlot;
    }

    changedAgendaIsos.forEach((iso) => {
      const cell = document.querySelector(`.agenda-cell[data-iso="${iso}"]`);
      if (!cell) return;
      const agendaItem = state.agenda[iso];
      const totalSecondsWorked = Object.values(agendaItem.tasksWorked || {}).reduce((sum, value) => sum + value, 0);
      const requiredMs = window.currentRequiredSlots ? window.currentRequiredSlots.get(iso) || 0 : 0;
      const bg = getCellBgStyles(agendaItem.busy, totalSecondsWorked, requiredMs);
      cell.style.background = bg.background;
      cell.style.backgroundColor = bg.backgroundColor;
    });

    const wasAllCompleted = Object.values(state.timeScales).every(scale =>
      getProgressElapsed(task, scale.id) >= task.times[scale.id].goal
    );

    const prevScaleCompletion = {};
    Object.values(state.timeScales).forEach(scale => {
      const totals = Object.values(state.tasks).reduce((acc, t) => {
        acc.elapsed += Math.min(getProgressElapsed(t, scale.id), Number(t.times[scale.id]?.goal) || 0);
        acc.goal += Number(t.times[scale.id]?.goal) || 0;
        return acc;
      }, { elapsed: 0, goal: 0 });
      prevScaleCompletion[scale.id] = totals.goal > 0 && totals.elapsed >= totals.goal;
    });

    let anyCrossed = false;
    Object.values(state.timeScales).forEach(scale => {
      if(!startCounters) startCounters = JSON.parse(JSON.stringify(task.times));
      if(!startCounters[scale.id]) startCounters[scale.id] = {elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1};

      const newElapsed = Math.round(startCounters[scale.id].elapsed + elapsedTime);
      const projectedElapsed = task.isHabit
        ? Math.max(
            (Number(task.times[scale.id].sessions) || 0) * (Number(task.sessionDuration) || 0),
            Math.min(newElapsed, ((Number(task.times[scale.id].sessions) || 0) + 1) * (Number(task.sessionDuration) || 0) - 1)
          )
        : newElapsed;
      if (getProgressElapsed(task, scale.id) < task.times[scale.id].goal && projectedElapsed >= task.times[scale.id].goal) {
        anyCrossed = true;
      }
      task.times[scale.id].elapsed = newElapsed;
    });

    const isAllCompleted = Object.values(state.timeScales).every(scale =>
      getProgressElapsed(task, scale.id) >= task.times[scale.id].goal
    );

    let scaleFinished = false;
    Object.values(state.timeScales).forEach(scale => {
      const totals = Object.values(state.tasks).reduce((acc, t) => {
        acc.elapsed += Math.min(getProgressElapsed(t, scale.id), Number(t.times[scale.id]?.goal) || 0);
        acc.goal += Number(t.times[scale.id]?.goal) || 0;
        return acc;
      }, { elapsed: 0, goal: 0 });

      const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
      if (isCompleted && !prevScaleCompletion[scale.id]) { scaleFinished = scale.id; }
    });

    if (anyCrossed) ding(1);
    if (isAllCompleted && !wasAllCompleted) ding(2);
    if (scaleFinished) {
      ding(3);
      streakIncreaseAnimation(scaleFinished);
    };

    UpdateTasksRender();
    Save(false);
  }
};

function streakIncreaseAnimation(scaleId) {
  const scale = state.timeScales[scaleId];
  if (!scale) return;

  const totals = Object.values(state.tasks).reduce((acc, t) => {
    acc.elapsed += Math.min(getProgressElapsed(t, scaleId), Number(t.times[scaleId]?.goal) || 0);
    acc.goal += Number(t.times[scaleId]?.goal) || 0;
    return acc;
  }, { elapsed: 0, goal: 0 });
  
  const taskPercentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
  const newStreak = getTimeScaleStreak(scaleId) + (taskPercentage >= 100 ? 1 : 0);
  const oldStreak = Math.max(0, newStreak - 1);

  const overlay = document.createElement('div');
  overlay.className = 'streak-overlay';

  const content = document.createElement('div');
  content.className = 'streak-content';

  const title = document.createElement('h2');
  title.className = 'streak-scale-name';
  title.innerText = `${scale.name} Complete!`;

  const ringContainer = document.createElement('div');
  ringContainer.className = 'streak-ring-container';

  ringContainer.innerHTML = `
    <svg class="progress-ring" width="300" height="300">
      <circle class="ring-bg" cx="150" cy="150" r="130" stroke-width="12" fill="transparent"/>
      <circle class="ring-fill" cx="150" cy="150" r="130" stroke-width="12" fill="transparent"/>
    </svg>
    <div class="streak-anim-badge${oldStreak === 0 ? ' streak-anim-inactive' : ''}">
      <svg class="streak-anim-svg" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
      </svg>
      <span class="streak-anim-number">${oldStreak}</span>
    </div>
  `;

  const text = document.createElement('div');
  text.className = 'streak-text';
  text.innerText = 'Streak Increased!';

  content.appendChild(title);
  content.appendChild(ringContainer);
  content.appendChild(text);
  overlay.appendChild(content);
  document.body.appendChild(overlay);

  void overlay.offsetWidth; 
  overlay.classList.add('active');

  const ringFill = ringContainer.querySelector('.ring-fill');
  const badge = ringContainer.querySelector('.streak-anim-badge');
  const numberEl = ringContainer.querySelector('.streak-anim-number');

  setTimeout(() => {
    ringFill.style.strokeDashoffset = '0'; 
  }, 300);

  setTimeout(() => {
    numberEl.innerText = newStreak;
    badge.classList.add('streak-bump');
    badge.classList.add('completed');
  }, 1800); 

  setTimeout(() => {
    overlay.classList.remove('active');
  }, 5000);
}

async function toggleTask(id, UITarget) {
  let task = state.tasks[id];
  if (!task) return; 
  checkTimeScaleDone();

  timerWorker.postMessage('stop'); 

  let cleanAgenda = {};
  Object.entries(state.agenda).forEach(([iso, item]) => {
    const hasData = item.busy || (item.tasksWorked && Object.keys(item.tasksWorked).length > 0);
    if (hasData) {
      cleanAgenda[iso] = item;
    }
  });
  state.agenda = cleanAgenda;

  if (task.running) {
    task.running = false;
    document.body.classList.remove("active");
    const user = auth.currentUser;
    if (user) {
      isSavingLocally = true;
      let updates = { 
        [`tasks/${task.id}/running`]: false,
        [`tasks/${task.id}/lastTimerUpdateAt`]: task.lastTimerUpdateAt || Date.now(),
        [`tasks/${task.id}/agendaRecordedAt`]: task.agendaRecordedAt || task.lastTimerUpdateAt || Date.now(),
        [`agenda`]: state.agenda
      };
      Object.keys(state.timeScales).forEach(scaleId => {
        if (!task.times) task.times = {};
        if (!task.times[scaleId]) task.times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
        updates[`tasks/${task.id}/times/${scaleId}/elapsed`] = task.times[scaleId].elapsed;
      });
      update(ref(db, `users/${user.uid}`), updates);
    }
    
    await Save(false);
    UpdateTasksRender();
    RenderAgenda();
  } else {
    document.body.classList.add("active");
    Object.values(state.tasks).forEach((t) => {
      if (t.running) {
        t.running = false;
        const user = auth.currentUser;
        if (user) {
          isSavingLocally = true;
          let updates = { 
            [`tasks/${t.id}/running`]: false,
            [`tasks/${t.id}/lastTimerUpdateAt`]: t.lastTimerUpdateAt || Date.now(),
            [`tasks/${t.id}/agendaRecordedAt`]: t.agendaRecordedAt || t.lastTimerUpdateAt || Date.now(),
            [`agenda`]: state.agenda
          };
          Object.keys(state.timeScales).forEach(scaleId => {
            if (!t.times) t.times = {};
            if (!t.times[scaleId]) t.times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
            updates[`tasks/${t.id}/times/${scaleId}/elapsed`] = t.times[scaleId].elapsed;
          });
          update(ref(db, `users/${user.uid}`), updates);
        }
      }
    });
    
    task.running = true;
    if (!auth.currentUser) {
      task.timerBaseline = JSON.parse(JSON.stringify(task.times));
    }
    const user = auth.currentUser;
    if (user) {
      isSavingLocally = true;
      update(ref(db, `users/${user.uid}/tasks/${task.id}`), {
        running: true,
        startedAt: serverTimestamp(),
        lastTimerUpdateAt: serverTimestamp(),
        agendaRecordedAt: serverTimestamp()
      });
    }

    startTime = new Date().getTime();
    lastTime = startTime;
    task.startedAt = startTime;
    task.lastTimerUpdateAt = startTime;
    task.agendaRecordedAt = startTime;
    startCounters = getTimerBaseline(task);

    UpdateTasksRender();
    UpdateTimeScalesRender();
    timerWorker.postMessage('start');
  }
}

function snapSession(taskId) {
  let task = state.tasks[taskId];
  if (!task || !task.isHabit) return;

  let anyCrossed = false;
  let isAllCompleted = true;
  let wasAllCompleted = Object.values(state.timeScales).every(scale =>
    getProgressElapsed(task, scale.id) >= task.times[scale.id].goal
  );

  const prevScaleCompletion = {};
  Object.values(state.timeScales).forEach(scale => {
    const totals = Object.values(state.tasks).reduce((acc, t) => {
      acc.elapsed += Math.min(getProgressElapsed(t, scale.id), Number(t.times[scale.id]?.goal) || 0);
      acc.goal += Number(t.times[scale.id]?.goal) || 0;
      return acc;
    }, { elapsed: 0, goal: 0 });
    prevScaleCompletion[scale.id] = totals.goal > 0 && totals.elapsed >= totals.goal;
  });

  Object.keys(state.timeScales).forEach(scaleId => {
    if(task.times[scaleId]) {
      let currentSessions = task.times[scaleId].sessions || 0;
      let newSessions = currentSessions + 1;
      
      let goal = task.times[scaleId].goal;
      let oldElapsed = getProgressElapsed(task, scaleId);

      task.times[scaleId].sessions = newSessions;
      let newElapsed = getProgressElapsed(task, scaleId);

      if (oldElapsed < goal && newElapsed >= goal) {
        anyCrossed = true;
      }
      
      if (newElapsed < goal) {
        isAllCompleted = false;
      }
    }
  });

  let scaleFinished = false;
  Object.values(state.timeScales).forEach(scale => {
    const totals = Object.values(state.tasks).reduce((acc, t) => {
      acc.elapsed += Math.min(getProgressElapsed(t, scale.id), Number(t.times[scale.id]?.goal) || 0);
      acc.goal += Number(t.times[scale.id]?.goal) || 0;
      return acc;
    }, { elapsed: 0, goal: 0 });

    const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
    if (isCompleted && !prevScaleCompletion[scale.id]) { 
      scaleFinished = scale.id; 
    }
  });

  if (anyCrossed) ding(1);
  if (isAllCompleted && !wasAllCompleted) ding(2);
  if (scaleFinished) {
    ding(3);
    streakIncreaseAnimation(scaleFinished);
  }

  Save(true);
  RenderTasks();
  RenderAgenda();
  UpdateTimeScalesRender();
}

window.snapSession = snapSession;

function moveTaskUp(id) {
  let tasksArray = Object.values(state.tasks).sort((a, b) => a.order - b.order);
  const index = tasksArray.findIndex(t => t.id === id);
  
  if (index > 0) {
    let currentTask = tasksArray[index];
    let prevTask = tasksArray[index - 1];
    
    let tempOrder = currentTask.order;
    state.tasks[currentTask.id].order = prevTask.order;
    state.tasks[prevTask.id].order = tempOrder;
    
    Save(true);
    RenderTasks();
  }
}

async function editTask(id, creation = false) {
  if (!creation) {
    await Load();
  }
  let task = state.tasks[id];
  if (task.running){ window.alert("Please stop the task before editing it."); return; }
  
  let tasksArray = Object.values(state.tasks).sort((a, b) => a.order - b.order);
  let taskIndex = tasksArray.findIndex(t => t.id === id);
  
  document.getElementById("modal-title").innerText = creation ? "Create Task" :"Edit Task";
  document.getElementById("modal-body").innerHTML = `
    <div class="form-group">
      <label>Name <span style="color:red">*</span></label>
      <input type="text" id="modal-taskName" value="${task.name}">
    </div>
    
    <div class="form-group" style="margin: var(--spacing-lg) 0;">
      <label><input type="checkbox" id="modal-isHabit" ${task.isHabit ? 'checked' : ''} onchange="document.getElementById('habit-view').style.display = this.checked ? 'block' : 'none'; document.getElementById('standard-view').style.display = this.checked ? 'none' : 'block';"> Track by sessions</label>
    </div>

    <div id="habit-view" style="display: ${task.isHabit ? 'block' : 'none'};">
      <p class="duration-input-help">Use h, min, and s as needed (e.g. 1h 30min 15s). Bare numbers mean minutes, or seconds after minutes.</p>
      <div class="form-group">
        <label>Time per session <span style="color:red">*</span></label>
        <input type="text" class="duration-input" id="modal-session-duration" value="${formatDurationInput(task.sessionDuration || 1800)}" placeholder="e.g. 1h 30min" aria-label="Time per session">
      </div>
      ${
        Object.values(state.timeScales).map(scale => {
          const ts = task.times[scale.id]?.targetSessions || 1;
          const currentSessions = task.times[scale.id]?.sessions || 0;
          const elapsedSeconds = Number(task.times[scale.id]?.elapsed) || 0;
          return `
            <div style="display: flex; gap: 15px; margin-bottom: 10px; flex-wrap: wrap;">
              <div class="form-group" style="flex: 1; margin-bottom: 0;">
                <label>${scale.name} Completed Sessions</label>
                <input type="number" id="modal-completed-${scale.id}" value="${currentSessions}" min="0" style="width: 100%;">
              </div>
              <div class="form-group" style="flex: 1; margin-bottom: 0;">
                <label>${scale.name} Target Sessions <span style="color:red">*</span></label>
                <input type="number" id="modal-target-${scale.id}" value="${ts}" min="0" style="width: 100%;">
              </div>
              <div class="form-group" style="flex: 1 1 100%; margin-bottom: 0;">
                <label>${scale.name} Elapsed Time</label>
                <input type="text" class="duration-input" id="modal-elapsed-${scale.id}" value="${formatDurationInput(elapsedSeconds)}" placeholder="e.g. 1h 30min" aria-label="${escapeHtml(scale.name)} elapsed time">
              </div>
            </div>
          `;
        }).join("")
      }
    </div>

    <div id="standard-view" style="display: ${task.isHabit ? 'none' : 'block'};">
      <p class="duration-input-help">Use h, min, and s as needed (e.g. 1h 30min 15s). Bare numbers mean minutes, or seconds after minutes.</p>
      ${
        Object.values(state.timeScales).map((scale) => {
          const elapsedSecs = task.times[scale.id]?.elapsed || 0;
          const goalSecs = task.times[scale.id]?.goal || 0;

          return `
            <div class="form-group">
              <label>${scale.name} <span style="color:red">*</span></label>
              <div class="duration-input-pair">
                <div class="form-group">
                  <label for="modal-task-${scale.id}-elapsed">Elapsed</label>
                  <input type="text" class="duration-input" id="modal-task-${scale.id}-elapsed" value="${formatDurationInput(elapsedSecs)}" placeholder="e.g. 1h 30min">
                </div>
                <span class="duration-input-separator" aria-hidden="true">/</span>
                <div class="form-group">
                  <label for="modal-task-${scale.id}-goal">Goal</label>
                  <input type="text" class="duration-input" id="modal-task-${scale.id}-goal" value="${formatDurationInput(goalSecs)}" placeholder="e.g. 2h">
                </div>
              </div>
            </div>
          `;
        }).join("")
      }
    </div>
  `;
  attachDurationInputGuards(document.getElementById("modal-body"));

  const moveUpButtonHTML = taskIndex > 0 
    ? `<button class="btn btn-secondary" id="move-up-button" onclick="moveTaskUp('${task.id}')" style="margin-right: 5px;">Move Up</button>` 
    : '';

  document.getElementById('btn-submit').insertAdjacentHTML('beforebegin', `
    ${moveUpButtonHTML}
    <button class="btn btn-danger" id="delete-button" onclick="deleteTask('${task.id}')" style="margin-right: 5px;">Delete</button>
  `);

  document.getElementById("btn-submit").innerText = creation ? "Create" : "Save Changes";
  document.getElementById("btn-submit").onclick = function() {
    const newName = document.getElementById("modal-taskName").value;
    if (!newName) { alert("Invalid input. Please try again."); return; }
    
    const newIsHabit = document.getElementById("modal-isHabit").checked;

    if (task.isHabit !== newIsHabit) {
      if (!window.confirm("Changing the task type will reset your current progress for this task. Are you sure you want to continue?")) {
        return;
      }
    }

    if (newIsHabit) {
      const sessionDuration = readDurationInput("modal-session-duration");
      if (sessionDuration === null) return;
      const habitScaleValues = [];
      for (const scale of Object.values(state.timeScales)) {
        const elapsed = readDurationInput(`modal-elapsed-${scale.id}`);
        if (elapsed === null) return;
        habitScaleValues.push({
          scale,
          elapsed,
          targetSessions: parseInt(document.getElementById(`modal-target-${scale.id}`).value) || 0,
          completedSessions: parseInt(document.getElementById(`modal-completed-${scale.id}`).value) || 0
        });
      }

      task.sessionDuration = sessionDuration;
      habitScaleValues.forEach(({ scale, elapsed, targetSessions, completedSessions }) => {
        task.times[scale.id].targetSessions = targetSessions;
        task.times[scale.id].sessions = completedSessions;
        task.times[scale.id].elapsed = elapsed;
        task.times[scale.id].goal = targetSessions * task.sessionDuration;
      });

    } else {
      const standardScaleValues = [];
      for (const scale of Object.values(state.timeScales)) {
        const elapsed = readDurationInput(`modal-task-${scale.id}-elapsed`);
        if (elapsed === null) return;
        const goal = readDurationInput(`modal-task-${scale.id}-goal`);
        if (goal === null) return;
        standardScaleValues.push({ scale, elapsed, goal });
      }
      task.times = standardScaleValues.reduce((acc, { scale, elapsed, goal }) => {
        acc[scale.id] = {
          ...task.times[scale.id],
          elapsed,
          goal
        };
        return acc;
      }, {});
    }

    task.name = newName;
    task.isHabit = newIsHabit;

    const user = auth.currentUser;
    if (user) {
      isSavingLocally = true;
      update(ref(db, `users/${user.uid}/tasks/${task.id}`), { name: task.name, times: task.times, isHabit: task.isHabit, sessionDuration: task.sessionDuration });
      Save(false);
    } else { Save(true); }
    RenderTasks(); RenderTimeScales(); closeModal("modal");
  }
  openModal("modal");
}

function deleteTask(id) {
  if (state.tasks[id] && window.confirm(`Are you sure you want to delete "${state.tasks[id].name}"`)) {
    delete state.tasks[id];
  }
  Save(true); RenderTimeScales(); RenderTasks(); RenderAgenda(); closeModal("modal")
}

function createNewSubtask(taskId) {
  if (auth.currentUser && !hasSyncedWithFirebase) {
    showFirebaseUpdateWarning("out-of-sync");
    return;
  }
  let task = state.tasks[taskId];
  if (!task.subtasks) task.subtasks = {};
  
  let subtaskId = crypto.randomUUID();
  task.subtasks[subtaskId] = { id: subtaskId, name: "New subtask", done: false, deadline: null, cycle: null };
  openEditSubtaskModal(subtaskId, true);
}

function toggleSubtask(taskId, subtaskId) {
  if (auth.currentUser && !hasSyncedWithFirebase) {
    showFirebaseUpdateWarning("out-of-sync");
    return;
  }

  let task = state.tasks[taskId];
  if (!task || !task.subtasks) return;
  let subtask = task.subtasks[subtaskId];
  if (!subtask) return;

  subtask.done = !subtask.done;

  if (subtask.deleteTimeout) {
    clearTimeout(subtask.deleteTimeout);
    subtask.deleteTimeout = null;
  }

  const user = auth.currentUser;

  if (subtask.done) {
    scheduleSubtaskCompletion(taskId, subtaskId);
  } else {
    if (user) {
      isSavingLocally = true;
      update(ref(db, `users/${user.uid}/tasks/${taskId}/subtasks/${subtaskId}`), {
        done: false
      });
      Save(false);
    } else {
      Save(true);
    }
  }
  
  RenderTasks();
}

function getLocalYYYYMMDD(date) {
  const tzOffset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - tzOffset).toISOString().split('T')[0];
}

window.undoStudySessionInModal = function(btn) {
  const container = btn.parentElement;
  const label = container.querySelector('label');
  const cb = container.querySelector('.study-day-cb');
  const textSpan = container.querySelector('.study-date-text');
  
  label.style.textDecoration = 'none';
  label.style.opacity = '1';
  
  cb.setAttribute('data-completed', 'false');
  
  textSpan.innerText = textSpan.innerText.replace(' (Done)', '');
  btn.style.display = 'none';
};

function openEditSubtaskModal(subtaskId, creation=false) {
  let taskId = Object.keys(state.tasks).find(tid => state.tasks[tid].subtasks && state.tasks[tid].subtasks[subtaskId]);
  if (!taskId) return;
  let task = state.tasks[taskId];
  let subtask = task.subtasks[subtaskId];

  document.getElementById("modal-title").innerText = creation ? "Create Subtask" : "Edit Subtask";
  document.getElementById("modal-body").innerHTML = `
    <div class="form-group">
      <label>Subtask Name <span style="color:red">*</span></label>
      <input type="text" id="modal-subtaskName" value="${subtask.name}">
    </div>
    <div class="form-group">
      <label>Description</label>
      <textarea id="modal-subtaskDescription" rows="7" resize="vertical">${escapeHtml(subtask.description || '')}</textarea>
    </div>
    <div class="form-group">
      <label>Deadline</label>
      <input type="date" id="modal-subtaskDeadline" value="${subtask.deadline ? getLocalYYYYMMDD(new Date(subtask.deadline)) : ''}">
    </div>
    <div class="form-group">
      <label>Cycle</label>
      <label><input type="checkbox" id="modal-subtaskCycle" ${subtask.cycle ? 'checked' : ''}> Repeating subtask</label>
      <label id="modal-subtaskCycleLabel" style="${subtask.cycle ? '' : 'display: none;'}">Repeat every <input type="number" id="modal-subtaskCycleDays" value="${subtask.cycle || 1}" min="1" style="width: 60px;"> days</label>
    </div>
    <div class="form-group">
      <label>Study</label>
      <label><input type="checkbox" id="modal-subtaskStudy" ${subtask.study ? 'checked' : ''}> Need to study</label>
    </div>
    <div class="form-group" id="modal-studyDaysContainer" style="display: none; background: #f9f9f9; padding: 10px; border-radius: 5px;">
      <!-- Study days will be injected here -->
    </div>
    <div class="form-group" id="warning-field-modal" style="display:none;">
      <p style="color: red;" id="warning-modal"></p>
    </div>
  `;

  document.getElementById("modal-subtaskCycle").addEventListener("change", function() {
    const cycleLabel = document.getElementById("modal-subtaskCycleLabel");
    cycleLabel.style.display = this.checked ? '' : 'none';
  });

  const studyCheckbox = document.getElementById("modal-subtaskStudy");
  const deadlineInput = document.getElementById("modal-subtaskDeadline");
  const studyContainer = document.getElementById("modal-studyDaysContainer");

  function renderStudyDays() {
    if (!studyCheckbox.checked) {
      studyContainer.style.display = "none";
      return;
    }
    
    const deadlineVal = deadlineInput.value;
    if (!deadlineVal) {
      studyContainer.style.display = "block";
      studyContainer.innerHTML = "<p style='color: #666; font-size: 0.9em;'>Please set a deadline to schedule study days.</p>";
      return;
    }

    studyContainer.style.display = "block";
    const deadline = new Date(deadlineVal);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const diffDays = Math.ceil((deadline.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    
    if (diffDays <= 0) {
      studyContainer.innerHTML = "<p style='color: #666; font-size: 0.9em;'>Deadline is too soon to schedule upcoming study days.</p>";
      return;
    }

    let recommendedDays = new Set();
    let currentStudyDay = 0;
    let interval = 1;
    
    while (currentStudyDay < diffDays) {
      recommendedDays.add(currentStudyDay);
      currentStudyDay += interval;
      interval *= 2; 
    }
    if (diffDays > 1) {
      recommendedDays.add(diffDays - 1);
    }
    if (diffDays > 2) {
      recommendedDays.add(diffDays - 2);
    }

    let html = '<label style="font-size: 0.9em; margin-bottom: 5px; display: block;">Select study days (Spaced Repetition Schedule):</label><div style="max-height: 120px; overflow-y: auto; display: flex; flex-direction: column; gap: 5px;">';
    
    for (let i = 0; i < diffDays; i++) {
      let d = new Date(today);
      d.setDate(d.getDate() + i);
      let dStr = getLocalYYYYMMDD(d);
      
      let isChecked = recommendedDays.has(i);
      let isCompleted = false;

      if (subtask.studyDays) {
        let existing = subtask.studyDays.find(sd => sd.date === dStr);
        if (existing) {
          isChecked = true;
          isCompleted = existing.completed;
        } else if (subtask.studyDays.length > 0) {
          isChecked = false;
        }
      }

      html += `
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 2px;">
          <label style="font-size: 0.9em; margin: 0; cursor: pointer; ${isCompleted ? 'text-decoration: line-through; opacity: 0.6;' : ''}">
            <input type="checkbox" class="study-day-cb" value="${dStr}" data-completed="${isCompleted}" ${isChecked ? 'checked' : ''}> 
            <span class="study-date-text">${d.toLocaleDateString('en-GB')} ${i === 0 ? '(Today)' : ''} ${isCompleted ? ' (Done)' : ''}</span>
          </label>
          ${isCompleted ? `<span style="cursor: pointer; color: #1976d2; font-size: 0.85em; padding: 2px 5px;" onclick="undoStudySessionInModal(this)">Undo</span>` : ''}
        </div>
      `;
    }
    html += '</div>';
    studyContainer.innerHTML = html;
  }

  studyCheckbox.addEventListener("change", renderStudyDays);
  deadlineInput.addEventListener("change", renderStudyDays);
  
  if (subtask.study) renderStudyDays();

  document.getElementById("btn-submit").innerText = creation ? "Create" : "Save Changes";
  document.getElementById("btn-submit").onclick = function() {
    const newName = document.getElementById("modal-subtaskName").value;
    const newDescription = document.getElementById("modal-subtaskDescription").value;
    const newDeadline = deadlineInput.value;
    const isCycleChecked = document.getElementById("modal-subtaskCycle").checked;
    const cycleDays = parseInt(document.getElementById("modal-subtaskCycleDays").value, 10);
    const isStudyChecked = studyCheckbox.checked;
    
    if (isCycleChecked && !newDeadline) {
      document.getElementById("warning-modal").innerText = "Deadline is required for repeating subtasks.";
      document.getElementById("warning-field-modal").style.display = "block";
      return;
    }

    let newStudyDays = [];
    if (isStudyChecked && newDeadline) {
      document.querySelectorAll(".study-day-cb").forEach(cb => {
        if (cb.checked) {
          const wasCompleted = cb.getAttribute('data-completed') === 'true';
          newStudyDays.push({ date: cb.value, completed: wasCompleted });
        }
      });
      newStudyDays.sort((a, b) => new Date(a.date) - new Date(b.date));
    }

    subtask.name = newName;
    subtask.description = newDescription;
    subtask.deadline = newDeadline ? new Date(newDeadline).toISOString() : null;
    subtask.cycle = isCycleChecked ? (isNaN(cycleDays) ? 1 : cycleDays) : null;
    subtask.study = isStudyChecked;
    subtask.studyDays = isStudyChecked ? newStudyDays : null;

    const user = auth.currentUser;
    if (user) {
      isSavingLocally = true;
      update(ref(db, `users/${user.uid}/tasks/${taskId}/subtasks/${subtaskId}`), { 
        id: subtask.id,
        name: subtask.name, 
        description: subtask.description,
        done: subtask.deleteTimeout ? false : !!subtask.done,
        deadline: subtask.deadline,
        cycle: subtask.cycle,
        study: subtask.study,
        studyDays: subtask.studyDays
      });
      Save(false);
    } else { Save(true); }
    RenderTasks(); closeModal("modal");
  }

  openModal("modal");
}

function markStudied(taskId, subtaskId, dateStr) {
  let subtask = state.tasks[taskId]?.subtasks?.[subtaskId];
  if (!subtask || !subtask.studyDays) return;
  
  let studySession = subtask.studyDays.find(sd => sd.date === dateStr);
  if (studySession) {
    studySession.completed = true;
    
    const user = auth.currentUser;
    if (user) {
      update(ref(db, `users/${user.uid}/tasks/${taskId}/subtasks/${subtaskId}`), { 
        studyDays: subtask.studyDays 
      });
      Save(false);
    } else {
      Save(true);
    }
    RenderTasks();
  }
}

function deleteSubtask(taskId, subtaskId) {
  const task = state.tasks[taskId];
  if (task && task.subtasks) {
    if (task.subtasks[subtaskId]?.deleteTimeout) {
      clearTimeout(task.subtasks[subtaskId].deleteTimeout);
    }
    delete task.subtasks[subtaskId];
  }
  
  const user = auth.currentUser;
  if (user) {
    isSavingLocally = true;
    update(ref(db, `users/${user.uid}/tasks/${taskId}/subtasks`), {
      [subtaskId]: null
    });
    Save(false);
  } else {
    Save(true);
  }
  RenderTasks();
}

function getHabitProgress(task, scaleId) {
  const time = task.times[scaleId];
  const sessionDuration = Number(task.sessionDuration) || 0;
  const completedSessions = Number(time.sessions) || 0;
  const targetSessions = Number(time.targetSessions) || 0;
  const elapsed = Number(time.elapsed) || 0;
  const minimumElapsed = completedSessions * sessionDuration;
  const nextSessionLimit = Math.max(0, (completedSessions + 1) * sessionDuration - 1);
  const progressElapsed = Math.max(minimumElapsed, Math.min(elapsed, nextSessionLimit));
  const progressGoal = targetSessions * sessionDuration;

  return progressGoal > 0 ? Math.min(100, (progressElapsed / progressGoal) * 100) : 0;
}

function getProgressGoal(task, scaleId) {
  const time = task.times?.[scaleId];
  return task.isHabit
    ? (Number(time?.targetSessions) || 0) * (Number(task.sessionDuration) || 0)
    : Number(time?.goal) || 0;
}

function getProgressElapsed(task, scaleId) {
  const time = task.times[scaleId];
  const goal = getProgressGoal(task, scaleId);
  return Math.round(task.isHabit ? (getHabitProgress(task, scaleId) / 100) * goal : Number(time?.elapsed) || 0);
}

function attachSubtaskDeadlineTooltips() {
  document.querySelectorAll(".subtask-deadline-tag").forEach((tag) => {
    Tooltip.bind(tag, (el) => {
      const taskId = el.dataset.taskId;
      const subtaskId = el.dataset.subtaskId;
      const task = state.tasks[taskId];
      if (!task || !task.subtasks) return null;
      const subtask = task.subtasks[subtaskId];
      if (!subtask) return null;

      const deadlineDate = new Date(subtask.deadline);
      const isRepeating = !!subtask.cycle;

      return `
        <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 6px;">
          ${subtask.name}
        </div>
        <div style="margin-bottom: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"><strong>Task:</strong> ${task.name}</div>
        <div style="margin-bottom: 4px;"><strong>Due:</strong> ${deadlineDate.toLocaleDateString('en-GB')}</div>
        ${isRepeating ? `<div style="margin-bottom: 4px;"><strong>Repeats:</strong> Every ${subtask.cycle > 1 ? subtask.cycle : ""} day${subtask.cycle > 1 ? "s" : ""}</div>` : ''}
      `;
    });
  });
}


function renderTaskProgressList(task, escapeStr, firstRender = false, inFocusedView = false) {
  const progressKey = taskProgressGroupKey(task.id);
  const groupExpanded = inFocusedView || expandedProgressGroups.has(progressKey);
  const hoverOnly = !inFocusedView && hoverOnlyProgressGroups.has(progressKey);
  const itemExpanded = groupExpanded && !hoverOnly;
  const sTaskId = escapeStr(task.id);

  return `
    <div class="task-progress-list${hoverOnly ? " hover-expanded" : ""}">
      ${Object.values(state.timeScales).map((scale) => {
        const time = task.times?.[scale.id];
        if (!time) return "";
        const goalValue = getProgressGoal(task, scale.id);
        if (goalValue <= 0) return "";
        const progress = firstRender
          ? 0
          : task.isHabit
            ? getHabitProgress(task, scale.id)
            : ((Number(time.elapsed) || 0) / goalValue) * 100;
        const circleProgress = Math.max(0, Math.min(100, progress));
        const elapsed = new Date((Number(time.elapsed) || 0) * 1000).toISOString().substring(11, 19);
        const goal = new Date(goalValue * 1000).toISOString().substring(11, 19);
        const remaining = new Date(Math.max(0, goalValue - (Number(time.elapsed) || 0)) * 1000).toISOString().substring(11, 19);
        let indicatorLabel = `${Math.round(progress)}%`;
        let labelMiddle = `${progress.toFixed(1)}%`;
        let labelRight = `${remaining} left`;
        let expandedDetail = `${elapsed} / ${goal}`;
        if (task.isHabit) {
          indicatorLabel = `${time.sessions || 0} / ${time.targetSessions || 0}`;
          labelMiddle = `${time.sessions || 0} / ${time.targetSessions || 0}`;
          const sessionsLeft = Math.max(0, (time.targetSessions || 0) - (time.sessions || 0));
          labelRight = `${sessionsLeft} session${sessionsLeft === 1 ? "" : "s"} left`;
          expandedDetail = `${time.sessions || 0} / ${time.targetSessions || 0} sessions · ${elapsed} tracked`;
        }

        return `
          <button type="button" class="task-progress-row${itemExpanded ? " expanded" : ""}" data-scale-id="${escapeHtml(scale.id)}" data-task-id="${sTaskId}" aria-expanded="${groupExpanded}" onclick="event.stopPropagation(); window.toggleProgressGroup(this, '.task-progress-row', '.task-progress-details');">
            <span class="task-progress-expanded-content">
              <span class="task-progress-title">${escapeHtml(scale.name)}</span>
              <span class="progress-bar task-progress-bar" data-progress="${circleProgress / 100}">
                <span class="progress-bar-fill" style="width: ${Math.min(progress, 100)}%;"></span>
                <svg class="progress-morph-shape" aria-hidden="true" focusable="false" preserveAspectRatio="none">
                  <path class="progress-morph-track" fill-rule="evenodd"></path>
                  <path class="progress-morph-fill" fill-rule="evenodd"></path>
                </svg>
                <span class="progress-indicator-value" aria-hidden="${groupExpanded}">${indicatorLabel}</span>
                <span class="task-progress-summary">
                  <span class="task-progress-percent">${labelMiddle}</span>
                  <span class="task-progress-remaining">${labelRight}</span>
                </span>
              </span>
              <span class="task-progress-details" aria-hidden="${!groupExpanded}">${expandedDetail}</span>
            </span>
          </button>
        `;
      }).join("")}
    </div>
  `;
}

function renderFocusedSubtasks(task, sTaskId, escapeStr) {
  return Object.values(task.subtasks || {}).sort((a, b) => {
    if (!a.deadline && b.deadline) return 1;
    if (a.deadline && !b.deadline) return -1;
    if (!a.deadline || !b.deadline) return a.name.localeCompare(b.name);
    return new Date(a.deadline) - new Date(b.deadline);
  }).map((subtask) => {
    const sSubtaskId = escapeStr(subtask.id);
    const description = typeof subtask.description === "string" ? subtask.description : "";
    const descriptionHtml = description.trim()
      ? `<span class="subtask-description"><span class="subtask-description-content">${escapeHtml(description)}</span></span>`
      : "";
    const descriptionIndicatorHtml = description.trim()
      ? `<span class="subtask-description-indicator" role="img" aria-label="Description available">...</span>`
      : "";
    const isChecked = subtask.done ? "checked" : "";
    const textStyle = subtask.done ? "text-decoration: line-through; opacity: 0.6;" : "";
    const classname = subtask.done
      ? subtask.cycle ? "task subtask-row cycle-subtask-done" : "task subtask-row subtask-done"
      : "task subtask-row";
    let dateHtml = "";
    let studyHtml = "";

    if (subtask.deadline) {
      const deadlineDate = new Date(subtask.deadline);
      const formattedDate = deadlineDate.toLocaleDateString("en-GB");
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffDays = Math.round((deadlineDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      let relativeTime;
      if (diffDays === 0) relativeTime = "today";
      else if (diffDays === 1) relativeTime = "1 day left";
      else if (diffDays === -1) relativeTime = "1 day ago";
      else if (diffDays > 0) relativeTime = `${diffDays} days left`;
      else relativeTime = `${Math.abs(diffDays)} days ago`;
      let hue = Math.max(0, 120 * (1 - Math.pow(1 / 3, diffDays / 7)));
      if (subtask.done && subtask.cycle) hue = 120;
      dateHtml = `<span class="subtask-deadline-tag" data-task-id="${sTaskId}" data-subtask-id="${sSubtaskId}" style="font-size: 0.8em; background-color: hsl(${hue}, 100%, 90%); color: hsl(${hue}, 100%, 30%); padding: 2px 6px; border-radius: 6px;">${subtask.cycle ? "⟳ " : ""}(${formattedDate}, ${relativeTime})</span>`;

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
              ${isReady ? `<button onclick="markStudied('${sTaskId}', '${sSubtaskId}', '${nextStudy.date}')" style="background: #1976d2; color: white; border: none; border-radius: 4px; padding: 1px 5px; font-size: 0.9em; cursor: pointer;">✓</button>` : ""}
            </span>`;
        }
      }
    }

    return `
      <div class="focused-subtask-entry">
        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px;" class="${classname} focused-subtask-row">
          <input type="checkbox" ${isChecked} onclick="toggleSubtask('${sTaskId}', '${sSubtaskId}')">
          <span class="subtask-main">
            <span class="subtask-name-row">
              <span style="font-weight: 500; ${textStyle}">${escapeHtml(subtask.name)}</span>
              ${descriptionIndicatorHtml}
            </span>
            ${descriptionHtml}
          </span>
          <div style="display: flex; align-items: center; gap: 6px; margin-left: auto;">
            ${studyHtml}
            ${dateHtml}
            <button type="button" class="focused-subtask-gear" aria-label="Edit subtask" onclick="openEditSubtaskModal('${sSubtaskId}')">⚙</button>
          </div>
        </div>
      </div>`;
  }).join("");
}

function findMainTaskCard(taskId) {
  return [...document.querySelectorAll("#task-list-container > .task[data-task-id]")]
    .find((card) => card.dataset.taskId === taskId) || null;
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
  if (!focusedCardResizeObserver) focusedCardResizeObserver = new ResizeObserver(syncGlass);
  focusedCardResizeObserver.disconnect();
  focusedCardResizeObserver.observe(card);
}

function setPageInert(on) {
  document.querySelectorAll("body > header, body > main").forEach((element) => { element.inert = on; });
}

function renderFocusedTask({ preserveScroll = true } = {}) {
  const focusedRoot = document.getElementById("focused-task-root");
  const task = state.tasks[focusedTaskId];
  if (!focusedRoot || !task) return;
  const { card, content } = ensureFocusedTaskElements(focusedRoot);
  const scrollTop = preserveScroll ? card.scrollTop : 0;
  const escapeStr = (str) => String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;");
  const sTaskId = escapeStr(task.id);

  card.classList.toggle("active", !!task.running);
  card.dataset.taskId = task.id;
  content.innerHTML = `
        <div class="focused-task-header">
          <button type="button" class="focused-task-back" aria-label="Close" onclick="closeFocusedTask()">✕</button>
          <h2 class="focused-task-name">${escapeHtml(task.name)}</h2>
          <div class="focused-task-actions">
            <button type="button" class="btn btn-primary focused-task-timer" data-task-action="timer" onclick="toggleTask('${sTaskId}', null)">${task.running ? "Stop timer" : "Start timer"}</button>
            ${task.isHabit ? `<button type="button" class="btn btn-secondary btn-snap" onclick="snapSession('${sTaskId}'); event.stopPropagation();">+1</button>` : ""}
            <button type="button" class="focused-task-gear" aria-label="Edit task" onclick="editTask('${sTaskId}')">⚙</button>
          </div>
        </div>
        <div class="task-title-row focused-task-progress-shell">
          ${renderTaskProgressList(task, escapeStr, false, true)}
        </div>
        <div class="subtask-area focused-task-subtasks" style="margin: 15px 0;">
          <div class="task focused-new-subtask" style="text-align: center; cursor: pointer; padding: 5px; font-size: 0.9em;" onclick="createNewSubtask('${sTaskId}')">+ New subtask</div>
          ${renderFocusedSubtasks(task, sTaskId, escapeStr)}
        </div>
  `;
  focusedRoot.classList.add("active");
  document.body.classList.add("focused-task-open");
  attachProgressHover(focusedRoot, ".task-progress-list", ".task-title-row");
  attachSubtaskDeadlineTooltips();
  observeFocusedCard(card);
  card.scrollTop = scrollTop;
  syncGlass();
  const source = findMainTaskCard(task.id);
  if (source) source.style.visibility = "hidden";
  setPageInert(true);
}

function cancelFocusedViewAnimations(root) {
  [root, ...root.querySelectorAll("*")].forEach((element) => {
    element.getAnimations().forEach((animation) => animation.cancel());
  });
  root.querySelectorAll(".task-progress-bar").forEach((bar) => bar._flyDone?.());
}

function animateFocusedView(card, opening) {
  const root = document.getElementById("focused-task-root");
  const view = root.querySelector(".focused-task-card");
  if (!card?.isConnected || !view) {
    syncGlass();
    return Promise.resolve();
  }

  const time = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600;
  const easing = `linear(${Array.from({ length: 21 }, (_, index) => ease(index / 20)).join(",")})`;
  const options = {
    duration: time,
    easing,
    fill: opening ? "backwards" : "both"
  };
  const running = [];
  const play = (element, onCard, full, animationOptions = options) => running.push(
    element.animate(opening ? [onCard, full] : [full, onCard], animationOptions).finished.catch(() => {})
  );

  const animationVersion = ++focusedViewAnimationVersion;
  focusedViewAnimating = true;
  if (!opening) cancelFocusedViewAnimations(root);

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
        borderRadius: "12px"
      },
      {
        left: `${dialogRect.left}px`,
        top: `${dialogRect.top}px`,
        width: `${dialogRect.width}px`,
        height: `${dialogRect.height}px`,
        borderRadius: "26px"
      }
    );
  }
  if (backdrop) play(backdrop, { opacity: 0 }, { opacity: 1 });

  [
    [".focused-task-name", ".task-title"],
    [".focused-task-gear", ".edit-icon"],
    [".btn-snap", ".btn-snap"],
    [".focused-task-back", ".open-task-button"],
    [".focused-new-subtask", ".subtask-area > .task"]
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
              transform: `translate(${sourceRect.left - viewRect.left}px, ${sourceRect.top - viewRect.top}px) scale(${scaleX}, ${scaleY})`
            },
            { transformOrigin: "0 0", transform: "none" }
          );
        });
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
        h: rect.height
      }]];
    }));
    running.push(flyProgress(group, boxes, cardOpen, opening, time));
  }

  const entries = [...view.querySelectorAll(".focused-subtask-entry")];
  const arriving = [view.querySelector(".focused-task-timer"), ...entries].filter(Boolean);
  const revealDuration = time ? Math.min(time, 220) : 0;
  arriving.forEach((element) => {
    const rowIndex = element.matches(".focused-subtask-entry") ? entries.indexOf(element) : 0;
    const delay = opening ? time + rowIndex * 45 : 0;
    const hidden = element.matches(".focused-subtask-entry")
      ? { opacity: 0, transform: "translateY(8px)" }
      : { opacity: 0 };
    const visible = element.matches(".focused-subtask-entry")
      ? { opacity: 1, transform: "translateY(0)" }
      : { opacity: 1 };
    play(element, hidden, visible, {
      ...options,
      duration: revealDuration,
      delay,
      fill: opening ? "backwards" : "both"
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

async function openFocusedTask(taskId) {
  const card = findMainTaskCard(taskId);
  if (!state.tasks[taskId] || !card || document.querySelector("main")?.classList.contains("give-up-locked")) return false;
  if (focusedTaskClosing) return false;
  if (focusedTaskId) return focusedTaskId === taskId;

  focusedTaskId = taskId;
  renderFocusedTask({ preserveScroll: false });
  const root = document.getElementById("focused-task-root");
  root.querySelector(".focused-task-back")?.focus({ preventScroll: true });
  await animateFocusedView(card, true);
  if (focusedTaskId !== taskId || focusedTaskClosing) return false;
  UpdateTasksRender();
  return true;
}

async function closeFocusedTask(instant = false, renderMain = true) {
  if (!focusedTaskId || (focusedTaskClosing && !instant)) return;
  const taskId = focusedTaskId;
  const root = document.getElementById("focused-task-root");
  const card = findMainTaskCard(taskId);
  const dialog = root.querySelector(".focused-task-card");
  if (!instant && card?.isConnected) {
    focusedTaskClosing = true;
    await animateFocusedView(card, false);
    focusedTaskClosing = false;
    if (focusedTaskId !== taskId) return;
  }

  focusedTaskId = null;
  focusedTaskClosing = false;
  focusedViewAnimationVersion++;
  focusedViewAnimating = false;
  cancelFocusedViewAnimations(root);
  dialog?.classList.remove("is-flying");
  const content = dialog?.querySelector(".focused-task-content");
  if (content) content.style.position = content.style.top = "";
  dialog?.querySelectorAll(".focused-subtask-entry").forEach((row) => { row.style.clipPath = ""; });
  root.classList.remove("active");
  dialog?.classList.remove("active");
  const source = findMainTaskCard(taskId);
  if (source) source.style.visibility = "";
  focusedCardResizeObserver?.disconnect();
  document.body.classList.remove("focused-task-open");
  setPageInert(false);
  if (renderMain) RenderTasks();
  if (!document.querySelector("main")?.classList.contains("give-up-locked")) {
    findMainTaskCard(taskId)?.querySelector(".open-task-button")?.focus({ preventScroll: true });
  }
}

function RenderTasks() {
  const container = document.getElementById("root-tasks");
  const firstRender = container.innerHTML === "";
  const sortedTasks = Object.values(state.tasks).sort((a, b) => a.order - b.order);
  const escapeStr = (str) => String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;");

  if (focusedTaskId && !state.tasks[focusedTaskId]) closeFocusedTask(true, false);

  container.innerHTML = `
    <h3>To-do List</h3>
    <div id="task-list-container">
      <div class="task" style="text-align: center; cursor: pointer;" onclick="createNewTask()">+ New Task</div>
      ${sortedTasks.map((task) => {
        const sTaskId = escapeStr(task.id);
        const taskProgressList = renderTaskProgressList(task, escapeStr, firstRender);
        return `
          <div class="task ${task.running ? "active" : ""}" data-task-id="${escapeHtml(task.id)}" style="cursor: pointer;" onclick="if (event.target.classList.contains('edit-icon') || event.target.closest('.subtask-area') || event.target.classList.contains('btn-snap') || event.target.closest('.open-task-button')) { return; } toggleTask('${sTaskId}', this)">
            <div class="task-main-content">
              <div class="task-title-row">
                <h3 class="task-title">${escapeHtml(task.name)}</h3>
                ${taskProgressList}
                <div class="task-title-actions" style="display: flex; gap: 10px;">
                  ${task.isHabit ? `<button class="btn btn-primary btn-sm btn-snap" onclick="snapSession('${sTaskId}'); event.stopPropagation();">+1</button>` : ""}
                  <button type="button" class="open-task-button" aria-label="Open task" onclick="event.stopPropagation(); openFocusedTask('${sTaskId}')">
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>
                  </button>
                </div>
              </div>
              <div class="subtask-area" style="margin: 15px 0;">
                <div class="task" style="text-align: center; cursor: pointer; padding: 5px; font-size: 0.9em; margin-bottom: 10px;" onclick="event.stopPropagation(); createNewSubtask('${sTaskId}')">+ New subtask</div>
              </div>
            </div>
          </div>`;
      }).join("")}
    </div>
  `;
  attachProgressHover(container, ".task-progress-list", ".task-title-row");
  if (focusedTaskId && state.tasks[focusedTaskId]) renderFocusedTask();
  if (firstRender) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        UpdateTasksRender();
        attachSubtaskDeadlineTooltips();
      });
    });
  } else {
    attachSubtaskDeadlineTooltips();
  }
}

function updateTaskProgress(task, taskContainer) {
  taskContainer.querySelectorAll(".task-progress-row").forEach((row) => {
    const scaleId = row.getAttribute("data-scale-id");
    const scale = state.timeScales[scaleId];
    const time = task.times?.[scaleId];
    if (!scale || !time) return;

    const goal = getProgressGoal(task, scale.id);
    const progress = task.isHabit
      ? getHabitProgress(task, scale.id)
      : goal > 0 ? ((Number(time.elapsed) || 0) / goal) * 100 : 0;
    const elapsed = new Date((Number(time.elapsed) || 0) * 1000).toISOString().substring(11, 19);
    const goalText = new Date(goal * 1000).toISOString().substring(11, 19);
    const remaining = new Date(Math.max(0, goal - (Number(time.elapsed) || 0)) * 1000).toISOString().substring(11, 19);
    const percentLabel = row.querySelector(".task-progress-percent");
    const remainingLabel = row.querySelector(".task-progress-remaining");
    const detailLabel = row.querySelector(".task-progress-details");
    const progressBarFill = row.querySelector(".progress-bar-fill");
    const progressIndicator = row.querySelector(".task-progress-bar");
    const indicatorLabel = task.isHabit
      ? `${time.sessions || 0} / ${time.targetSessions || 0}`
      : `${Math.round(progress)}%`;
    if (task.isHabit) {
      const sessionsLeft = Math.max(0, (time.targetSessions || 0) - (time.sessions || 0));
      if (percentLabel) percentLabel.textContent = `${time.sessions || 0} / ${time.targetSessions || 0}`;
      if (remainingLabel) remainingLabel.textContent = `${sessionsLeft} session${sessionsLeft === 1 ? "" : "s"} left`;
      if (detailLabel) detailLabel.textContent = `${time.sessions || 0} / ${time.targetSessions || 0} sessions · ${elapsed} tracked`;
    } else {
      if (percentLabel) percentLabel.textContent = `${progress.toFixed(1)}%`;
      if (remainingLabel) remainingLabel.textContent = `${remaining} left`;
      if (detailLabel) detailLabel.textContent = `${elapsed} / ${goalText}`;
    }
    if (progressBarFill) progressBarFill.style.width = `${Math.min(100, progress)}%`;
    if (progressIndicator && progressBarFill) {
      updateProgressIndicator(progressIndicator, progress, getComputedStyle(progressBarFill).backgroundColor, indicatorLabel);
    }
  });
}

function UpdateTasksRender() {
  const taskContainers = document.querySelectorAll("#task-list-container > .task[data-task-id]");
  const sortedTasks = Object.values(state.tasks).sort((a, b) => a.order - b.order);

  taskContainers.forEach((taskContainer, index) => {
    const task = sortedTasks[index];
    if (!task) return;
    taskContainer.classList.toggle("active", !!task.running);
    updateTaskProgress(task, taskContainer);
  });

  const focusedTask = focusedTaskId ? state.tasks[focusedTaskId] : null;
  const focusedCard = document.querySelector("#focused-task-root .focused-task-card");
  if (focusedTask && focusedCard) {
    focusedCard.classList.toggle("active", !!focusedTask.running);
    const taskName = focusedCard.querySelector(".focused-task-name");
    const timerButton = focusedCard.querySelector('[data-task-action="timer"]');
    if (taskName) taskName.textContent = focusedTask.name;
    if (timerButton) timerButton.textContent = focusedTask.running ? "Stop timer" : "Start timer";
    updateTaskProgress(focusedTask, focusedCard);
  }
}

function addTimeScale() {
  let dateTemp = new Date(); dateTemp.setHours(0, 0, 0, 0);
  const newScaleId = crypto.randomUUID();
  state.timeScales[newScaleId] = { id: newScaleId, name: "New time scale", duration: 1, start: dateTemp.toDateString() };

  let runningTask = null;
  Object.values(state.tasks).forEach((task) => {
    if (!task.times) task.times = {};
    task.times[newScaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
    if (task.isHabit) {
        task.times[newScaleId].goal = task.times[newScaleId].targetSessions * task.sessionDuration;
    }
    if (task.running) runningTask = task;
  });

  if (runningTask) {
    startTime = new Date().getTime();
    startCounters = JSON.parse(JSON.stringify(runningTask.times));
  }
  Save(true); RenderTimeScales(); RenderTasks(); RenderAgenda();
}

async function editTimeScale(id) {
  await Load()
  const scale = state.timeScales[id];
  document.getElementById("modal-title").innerText = "Edit Time Scale";
  document.getElementById("modal-body").innerHTML = `
    <div class="form-group ">
      <label>Name <span style="color:red">*</span></label>
      <input type="text" id="modal-timeScaleName" value="${scale.name}">
    </div>
    <div class="form-group ">
      <label>Duration (in days) <span style="color:red">*</span></label>
      <input type="number" id="modal-timeScaleDuration" value="${scale.duration}">
    </div>
    <div class="form-group ">
      <label>Start Date <span style="color:red">*</span></label>
      <input type="date" id="modal-timeScaleStart" value="${new Date(new Date(scale.start) - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]}">
    </div>
  `;
  document.getElementById('btn-submit').insertAdjacentHTML('beforebegin', `<button class="btn btn-danger" id="delete-button" onclick="deleteTimeScale('${scale.id}')">Delete</button>`);

  document.getElementById("btn-submit").innerText = "Save Changes";
  document.getElementById("btn-submit").onclick = function() {
    const newName = document.getElementById("modal-timeScaleName").value;
    const newDuration = parseInt(document.getElementById("modal-timeScaleDuration").value);
    const newStart = document.getElementById("modal-timeScaleStart").value;
    if (newName && !isNaN(newDuration) && newStart) {
      scale.name = newName;
      scale.duration = newDuration;
      scale.start = new Date(newStart + "T00:00:00").toISOString(); 
      Save(true); RenderTimeScales(); RenderTasks(); RenderAgenda(); closeModal("modal");
    } else { alert("Invalid input."); }
  }
  openModal("modal");
}

function deleteTimeScale(id) {
  if (state.timeScales[id] && window.confirm(`Are you sure you want to delete "${state.timeScales[id].name}"`)) {
    delete state.timeScales[id];
    Object.values(state.tasks).forEach(task => { if (task.times && task.times[id]) delete task.times[id]; });
  }
  Save(true); RenderTimeScales(); RenderTasks(); RenderAgenda(); closeModal("modal");
}

function formatDuration(ms) {
  let output = ms < 0 ? "-" : ""
  const totalSeconds = Math.floor(Math.abs(ms) / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const formattedTime = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  return days > 0 ? output + `${days.toString().padStart(2, "0")}:${formattedTime}` : output + formattedTime;
}

function formatDurationInput(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const units = [
    ["h", Math.floor(seconds / 3600)],
    ["min", Math.floor((seconds % 3600) / 60)],
    ["s", seconds % 60]
  ];
  const formatted = units.filter(([, value]) => value > 0).map(([unit, value]) => `${value}${unit}`);
  return formatted.length ? formatted.join(" ") : "0s";
}

function parseDurationInput(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;

  const match = text.match(/^\s*(?:(\d*)\s*h)?\s*(?:(\d*)\s*(?:min|mi|m))?\s*(?:(\d*)\s*s)?\s*(\d+)?\s*$/i);
  if (!match || match.slice(1).every(part => part === undefined)) return null;

  const [, hourPart, minutePart, secondPart, trailingNumber] = match;
  const hours = hourPart || "0";
  let minutes = minutePart || "0";
  let seconds = secondPart || "0";
  if (trailingNumber !== undefined) {
    if (secondPart !== undefined) return null;
    if (minutePart !== undefined) seconds = trailingNumber;
    else minutes = trailingNumber;
  }
  const durationSeconds = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return Number.isSafeInteger(durationSeconds) ? durationSeconds : null;
}

function isDurationInputPrefix(value) {
  return /^\s*(?:(?:(\d*)\s*h)?\s*(?:(\d*)\s*(?:min|mi|m))?\s*(?:(\d*)\s*s)?|(?:(\d*)\s*h)?\s*(?:(\d*)\s*(?:min|mi|m))?\s*\d+)\s*$/i.test(value);
}

function isValidDurationInput(value) {
  return isDurationInputPrefix(value) && parseDurationInput(value) !== null;
}

function attachDurationInputGuards(container) {
  container.querySelectorAll(".duration-input").forEach(input => {
    const wouldBeValue = insertedText => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      return input.value.slice(0, start) + insertedText + input.value.slice(end);
    };

    input.addEventListener("beforeinput", event => {
      if (!event.inputType.startsWith("insert") || event.data === null) return;
      if (!isValidDurationInput(wouldBeValue(event.data))) event.preventDefault();
    });

    input.addEventListener("paste", event => {
      const insertedText = event.clipboardData?.getData("text") ?? "";
      if (!isValidDurationInput(wouldBeValue(insertedText))) event.preventDefault();
    });

    let lastValidValue = input.value;
    input.addEventListener("input", () => {
      if (isValidDurationInput(input.value)) {
        lastValidValue = input.value;
      } else {
        input.value = lastValidValue;
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });
    input.addEventListener("blur", () => {
      const seconds = parseDurationInput(input.value);
      if (seconds === null) return;
      input.value = formatDurationInput(seconds);
      input.setCustomValidity("");
      lastValidValue = input.value;
    });
  });
}

function readDurationInput(id) {
  const input = document.getElementById(id);
  const seconds = parseDurationInput(input.value);
  if (seconds === null) {
    input.setCustomValidity("Enter a duration like 45min, 1h 30min, or 1h 30min 15s.");
    input.reportValidity();
    return null;
  }
  input.setCustomValidity("");
  return seconds;
}

function getTimeScaleStreak(scaleId) {
  const scaleStats = Object.values(state.statistics)
    .filter(stat => isRealProgressStat(stat) && stat.scaleId === scaleId)
    .sort((a,b) => new Date(b.start) - new Date(a.start)); 

  let streakInScales = 0;
  for (const stat of scaleStats) {
    const cappedTotalWorked = (stat.tasks || []).reduce((sum, task) => {
      return sum + Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
    }, 0);
    if (stat.goal === 0 || cappedTotalWorked >= stat.goal) { streakInScales++; } 
    else { break; }
  }
  return streakInScales;
}

function getTimeScaleCompletion(scale) {
  if (!scale) return 0;

  const totals = Object.values(state.tasks).reduce((acc, task) => {
    const taskTime = task.times?.[scale.id];
    if (!taskTime) return acc;

    const goal = Number(taskTime.goal) || 0;
    acc.elapsed += Math.min(getProgressElapsed(task, scale.id), goal);
    acc.goal += goal;
    return acc;
  }, { elapsed: 0, goal: 0 });

  if (totals.goal <= 0) return 100;
  return Math.min(100, (totals.elapsed / totals.goal) * 100);
}

let isEditingAgenda = false;
let isTimeScaleDetailsVisible = false;

let agendaOffsetDays = 0;
function shiftAgenda(direction) {
  if (direction === 'reset') {
    agendaOffsetDays = 0;
  } else {
    agendaOffsetDays += direction; 
  }
  RenderAgenda();
}
window.shiftAgenda = shiftAgenda;

function RenderTimeScales(agendaData = state.agenda) {
  if (checkTimeScaleDone()) return;
  const container = document.getElementById("root-time-scales");
  const progressBlockDefinitions = [
    { label: "Tasks" },
    { label: "Pace", detail: true, fillClass: "center-origin-fill positive" },
    { label: "Needed pace to complete", detail: true },
    { label: "Free time used" },
    { label: "Time" }
  ];
  const renderProgressBlocks = (scaleId) => {
    const progressKey = timeScaleProgressGroupKey(scaleId);
    const groupExpanded = expandedProgressGroups.has(progressKey);
    const hoverOnly = hoverOnlyProgressGroups.has(progressKey);
    const itemExpanded = groupExpanded && !hoverOnly;
    return progressBlockDefinitions.map(({ label, detail = false, fillClass = "" }) => `
    <button type="button" class="time-scale-progress-block${detail ? " detail" : ""}${itemExpanded ? " expanded" : ""}" data-progress-label="${label}" ${detail && !isTimeScaleDetailsVisible ? 'style="display: none;"' : ""} aria-expanded="${groupExpanded}" onclick="event.stopPropagation(); window.toggleProgressGroup(this, '.time-scale-progress-block', '.time-scale-progress-expanded');">
      <span class="time-scale-progress-expanded-content">
        <span class="time-scale-progress-meta">${label}</span>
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
    </button>
    `).join("");
  };
  container.innerHTML = `
    <h3>Time Scales</h3>
    <div id="time-scale-list-container">
      <div class="time-scale" style="text-align: center; cursor: pointer;" onclick="addTimeScale()">+ New Time Scale</div>
      ${Object.values(state.timeScales).map((scale)=>{
        const streakCount = getTimeScaleStreak(scale.id);
        const totals = Object.values(state.tasks).reduce((acc, task) => {
          acc.elapsed += Math.min(getProgressElapsed(task, scale.id), Number(task.times[scale.id]?.goal) || 0);
          acc.goal += Number(task.times[scale.id]?.goal) || 0;
          return acc;
        }, { elapsed: 0, goal: 0 });
        const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
        let streakClass = streakCount > 0 ? "active" : "inactive";
        if (isCompleted) {
          streakClass += " completed";
        }
        const startDate = new Date(scale.start);
        const endDate = addCalendarDays(startDate, scale.duration - 1);
        const startDateLabel = startDate.toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          ...(startDate.getFullYear() !== endDate.getFullYear() ? { year: "numeric" } : {})
        });
        const endDateLabel = endDate.toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric"
        });
        const periodLabel = scale.duration === 1
          ? startDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
          : `${startDateLabel} – ${endDateLabel}`;
        return `
          <div class="time-scale" data-scale-id="${scale.id}">
            <div class="time-scale-header" style="display: flex; align-items: center; gap: 8px;">
              <h3 style="margin: 0;">${scale.name}</h3>
              <div class="time-scale-period">
                <span class="time-scale-duration-badge">${scale.duration} day${scale.duration !== 1 ? "s" : ""}</span>
                <span class="time-scale-period-range">${periodLabel}</span>
              </div>
              <div class="streak-badge ${streakClass}" style="margin-right: auto; transform: scale(0.75); transform-origin: left center;">
                <svg class="flame-icon" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
                </svg>
                <span class="streak-number">${streakCount}</span>
              </div>
              <div onclick="openTimeScaleStatistics('${scale.id}')" class="stats-icon" style="cursor: pointer;">📊</div>
              <div onclick="editTimeScale('${scale.id}')" class="edit-icon" style="cursor: pointer;">⚙</div>
            </div>
            <div class="time-scale-progress-section${hoverOnlyProgressGroups.has(timeScaleProgressGroupKey(scale.id)) ? " hover-expanded" : ""}">
              ${renderProgressBlocks(scale.id)}
            </div>
          </div>
        `
      }).join("")}
    </div>
  `
  attachProgressHover(container, ".time-scale-progress-section", ".time-scale-progress-section");
  requestAnimationFrame(() => { requestAnimationFrame(() => { UpdateTimeScalesRender(agendaData); }); });
}

function toggleDetails(){
  const expanded = !isTimeScaleDetailsVisible;
  setAllProgressItemsExpanded(expanded, () => {
    isTimeScaleDetailsVisible = expanded;
  });
  
  const button = document.getElementById("toggle-details-button");
  if (button) {
    button.textContent = isTimeScaleDetailsVisible ? "Hide Details" : "Show Details";
  }
}

let hasRungToday = false;

function getWorkableTimeBetween(startMs, endMs, agendaData = state.agenda) {
  if (endMs <= startMs) return 0;
  const rawTimeMs = endMs - startMs;
  const slotDurationMs = 15 * 60 * 1000;
  let busyTimeMs = 0;

  Object.values(agendaData || {}).forEach(block => {
    if (block.busy && block.iso) {
      const blockStartMs = new Date(block.iso).getTime();
      const blockEndMs = blockStartMs + slotDurationMs;
      if (blockEndMs > startMs && blockStartMs < endMs) {
        busyTimeMs += (Math.min(endMs, blockEndMs) - Math.max(startMs, blockStartMs));
      }
    }
  });
  return Math.max(0, rawTimeMs - busyTimeMs);
}

function simulateWorkAllocation(agendaData = state.agenda, horizonMs = null, onlyScaleId = null) {
  const nowMs = Date.now();
  let allJobs = [];
  let maxCycleEndMs = nowMs;

  Object.values(state.tasks).forEach(task => {
    const scales = Object.values(state.timeScales)
      .filter(s => !onlyScaleId || s.id === onlyScaleId)
      .sort((a, b) => Number(a.duration) - Number(b.duration));
    let allocByDate = {};

    scales.forEach(scale => {
      const scaleStartMs = new Date(scale.start).getTime();
      const cycleDurationDays = Number(scale.duration) || 0;
      if (!Number.isFinite(scaleStartMs) || cycleDurationDays <= 0) return;

      let cycleStartDate = new Date(scaleStartMs);
      while (getCalendarDurationEnd(cycleStartDate, cycleDurationDays) <= nowMs) {
        cycleStartDate = addCalendarDays(cycleStartDate, cycleDurationDays);
      }

      let isCurrentCycle = true;
      while (cycleStartDate.getTime() < (Number.isFinite(horizonMs) ? horizonMs : Infinity)) {
        const cycleEndMs = getCalendarDurationEnd(cycleStartDate, cycleDurationDays);
        if (cycleEndMs > maxCycleEndMs) maxCycleEndMs = cycleEndMs;

        const goal = getProgressGoal(task, scale.id) * 1000;
        const elapsed = isCurrentCycle ? getProgressElapsed(task, scale.id) * 1000 : 0;
        const req = Math.max(0, goal - elapsed);

        let covered = 0;
        let d = new Date(cycleStartDate);
        while (d.getTime() < cycleEndMs) {
          const dStr = getLocalYYYYMMDD(d);
          covered += allocByDate[dStr] || 0;
          d = addCalendarDays(d, 1);
        }

        const deficit = req - covered;
        if (deficit > 0) {
          const lastDay = addCalendarDays(new Date(cycleEndMs), -1);
          const lastDayStr = getLocalYYYYMMDD(lastDay);
          allocByDate[lastDayStr] = (allocByDate[lastDayStr] || 0) + deficit;

          allJobs.push({
            taskId: task.id,
            scaleId: scale.id,
            scaleName: scale.name,
            cycleStartMs: cycleStartDate.getTime(),
            cycleEndMs,
            amountMs: deficit
          });
        }

        cycleStartDate = addCalendarDays(cycleStartDate, cycleDurationDays);
        isCurrentCycle = false;
        if (!Number.isFinite(horizonMs)) break;
      }
    });
  });

  let activeJobs = [];
  let markers = [];
  let pendingCompletedJobs = [];
  const requiredSlotMs = new Map();
  const requiredWorkTodayByTask = new Map();
  let timeMarker = maxCycleEndMs;
  let requiredWorkTodayMs = 0;
  const endOfTodayMs = new Date(new Date().setHours(23, 59, 59, 999)).getTime();
  const startOfTodayMs = getCalendarDayStart(new Date()).getTime();

  while (timeMarker > nowMs) {
    const markerDate = new Date(timeMarker);
    const minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
    const slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
    const slotStartTime = slotStart.getTime();

    if (timeMarker === slotStartTime) {
      timeMarker -= 1;
      continue;
    }

    const slotEndTime = timeMarker;
    const timeInThisSlot = slotEndTime - Math.max(slotStartTime, nowMs);

    for (let i = allJobs.length - 1; i >= 0; i--) {
      if (allJobs[i].cycleEndMs >= slotEndTime) {
        activeJobs.push(allJobs[i]);
        allJobs.splice(i, 1);
      }
    }

    const currentSlotIso = getSafeIsoString(slotStart);
    const isBusy = agendaData[currentSlotIso]?.busy;

    if (!isBusy) {
      let C = timeInThisSlot;
      while (C > 0 && activeJobs.length > 0) {
        activeJobs.sort((a, b) => a.cycleEndMs - b.cycleEndMs);

        const primaryJob = activeJobs[0];
        const alloc = Math.min(C, primaryJob.amountMs);

        // FIXED: only reduce the job being worked on (its deficit already
        // accounts for work covered by shorter scales)
        primaryJob.amountMs -= alloc;

        C -= alloc;

        if (slotStartTime >= startOfTodayMs && slotEndTime <= endOfTodayMs) {
          requiredWorkTodayMs += alloc;
          requiredWorkTodayByTask.set(
            primaryJob.taskId,
            (requiredWorkTodayByTask.get(primaryJob.taskId) || 0) + alloc
          );
        }

        const newlyCompleted = activeJobs.filter(j => j.amountMs <= 0);
        newlyCompleted.forEach(job => pendingCompletedJobs.push(job));

        activeJobs = activeJobs.filter(j => j.amountMs > 0);
      }

      const allocatedInSlot = timeInThisSlot - C;
      if (allocatedInSlot > 0) {
        requiredSlotMs.set(currentSlotIso, allocatedInSlot);
      }

      if (C > 0 && pendingCompletedJobs.length > 0) {
        const limitTimeMs = slotEndTime - (timeInThisSlot - C);
        pendingCompletedJobs.forEach(job => {
          markers.push({
            limitTimeMs,
            scaleName: job.scaleName,
            cycleEndMs: job.cycleEndMs,
            impossible: false
          });
        });
        pendingCompletedJobs = [];
      }
    }
    timeMarker -= timeInThisSlot;
  }

  if (pendingCompletedJobs.length > 0) {
    pendingCompletedJobs.forEach(job => {
      markers.push({
        limitTimeMs: nowMs,
        scaleName: job.scaleName,
        cycleEndMs: job.cycleEndMs,
        impossible: false
      });
    });
  }

  let overflowJobs = [];
  const remainingJobs = allJobs.concat(activeJobs).filter(j => j.amountMs > 0);

  const taskOverflows = {};
  for (let job of remainingJobs) {
    markers.push({
      limitTimeMs: nowMs,
      scaleName: job.scaleName,
      cycleEndMs: job.cycleEndMs,
      impossible: true
    });

    if (!taskOverflows[job.taskId] || job.amountMs > taskOverflows[job.taskId]) {
      taskOverflows[job.taskId] = job.amountMs;
    }
    overflowJobs.push(job);
  }

  Object.entries(taskOverflows).forEach(([taskId, amount]) => {
    requiredWorkTodayMs += amount;
    requiredWorkTodayByTask.set(taskId, (requiredWorkTodayByTask.get(taskId) || 0) + amount);
  });

  return { markers, requiredWorkTodayMs, requiredWorkTodayByTask, requiredSlotMs, overflowJobs };
}

function getScaleFreeTimeMs(scale, agendaData = state.agenda) {
  const now = Date.now();
  const end = getCalendarDurationEnd(scale.start, scale.duration);
  if (end <= now) return 0;

  const sim = simulateWorkAllocation(agendaData, null, scale.id);

  let required = 0;
  sim.requiredSlotMs.forEach(ms => { required += ms; });

  const overflowByTask = {};
  sim.overflowJobs.forEach(j => {
    overflowByTask[j.taskId] = Math.max(overflowByTask[j.taskId] || 0, j.amountMs);
  });
  required += Object.values(overflowByTask).reduce((a, b) => a + b, 0);

  const workable = getWorkableTimeBetween(now, end, agendaData);
  return workable - required;
}

function formatAlertMinutes(totalMinutes) {
  const m = Math.max(0, Math.round(totalMinutes));
  if (m === 0) return "0m";
  const days = Math.floor(m / 1440);
  const hours = Math.floor((m % 1440) / 60);
  const minutes = m % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function buildTimeAlert(availableMs, requiredMs) {
  const availableMin = Math.floor(Math.max(0, availableMs) / 60000);
  const requiredMin = Math.ceil(Math.max(0, requiredMs) / 60000);
  const isShort = requiredMin > availableMin;
  const fmt = formatAlertMinutes;

  if (isShort) {
    const fitPct = (availableMin / requiredMin) * 100;
    const shortMin = requiredMin - availableMin;
    const top = availableMin > 0
      ? `<div class="ta-group" style="width:${fitPct}%">
           <span class="ta-label ta-green">${fmt(availableMin)} will fit</span>
           <span class="ta-bracket ta-bracket-top"></span>
         </div>`
      : `<span class="ta-label ta-red">Nothing will fit</span>`;
    return {
      title: `You're ${fmt(shortMin)} short today`,
      bodyHtml: `
        <div class="ta-chart" role="img"
          aria-label="${fmt(availableMin)} of ${fmt(requiredMin)} of work will fit in the time left today">
          <div class="ta-row">${top}</div>
          <div class="ta-bar ta-bar-short"><div class="ta-fill" style="width:${fitPct}%"></div></div>
          <div class="ta-row">
            <div class="ta-group" style="width:100%">
              <span class="ta-bracket ta-bracket-bottom"></span>
              <span class="ta-label">${fmt(requiredMin)} of work left</span>
            </div>
          </div>
        </div>`
    };
  }

  const spareMin = availableMin - requiredMin;
  const workPct = (requiredMin / availableMin) * 100;
  const sparePct = 100 - workPct;
  const bottom = spareMin > 0
    ? `<div class="ta-group ta-group-end" style="width:${sparePct}%">
         <span class="ta-bracket ta-bracket-bottom"></span>
         <span class="ta-label">${fmt(spareMin)} free</span>
       </div>`
    : "";
  return {
    title: spareMin > 0 ? `${fmt(spareMin)} free time left` : "No free time left",
    bodyHtml: `
      <div class="ta-chart" role="img"
        aria-label="${fmt(requiredMin)} of work to do, ${fmt(spareMin)} of free time left">
        <div class="ta-row">
          <div class="ta-group" style="width:${workPct}%">
            <span class="ta-label ta-green">${fmt(requiredMin)} of work to do</span>
            <span class="ta-bracket ta-bracket-top"></span>
          </div>
        </div>
        <div class="ta-bar"><div class="ta-fill" style="width:${workPct}%"></div></div>
        <div class="ta-row">${bottom}</div>
      </div>`
  };
}

function UpdateTimeScalesRender(agendaData = previewAgenda || state.agenda) {
  checkTimeScaleDone();
  let timeScaleContainers = document.querySelectorAll(".time-scale");
  const now = new Date();
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  const workAllocation = simulateWorkAllocation(agendaData);
  const requiredWorkTodayMs = workAllocation.requiredWorkTodayMs;
  const todayWorkableRemainingMs = getWorkableTimeBetween(now.getTime(), endOfDay, agendaData);
  const freeTimeWarningThresholdMs = 5 * 60 * 1000;
  const isBehindSchedule = requiredWorkTodayMs > 0 && todayWorkableRemainingMs < requiredWorkTodayMs;
  const isLowFreeTimeWarning = requiredWorkTodayMs > 0 && (todayWorkableRemainingMs <= freeTimeWarningThresholdMs || isBehindSchedule);
  if (isLowFreeTimeWarning) {
    if (!hasRungToday) {
      if (hasEvaluatedInitialTimeAlert) ring();
      const alert = buildTimeAlert(
        Math.max(0, todayWorkableRemainingMs),
        Math.max(0, requiredWorkTodayMs)
      );
      document.getElementById("modal-title").innerText = alert.title;
      document.getElementById("modal-body").innerHTML = alert.bodyHtml;
      document.getElementById("modal").classList.add("time-alert");
      document.getElementById("btn-submit").innerText = "Got it";
      document.getElementById("btn-submit").onclick = function() { closeModal("modal"); };
      openModal("modal");
      hasRungToday = true;
    }
  } else if (requiredWorkTodayMs <= 0 || todayWorkableRemainingMs > Math.max(requiredWorkTodayMs, freeTimeWarningThresholdMs)) {
    hasRungToday = false;
  }
  if (hasCompletedInitialLoad) hasEvaluatedInitialTimeAlert = true;

  timeScaleContainers.forEach((timeScaleContainer) => {
    const scaleId = timeScaleContainer.dataset.scaleId;
    if (!scaleId) return;
    const scale = state.timeScales[scaleId];
    if (!scale) return;

    const totals = Object.values(state.tasks).reduce((acc, task) => {
      const goal = getProgressGoal(task, scale.id);
      const elapsed = getProgressElapsed(task, scale.id);
      acc.elapsed += Math.min(elapsed, goal);
      acc.goal += goal;
      return acc;
    }, { elapsed: 0, goal: 0 });

    const taskPercentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
    const currentTime = Date.now();
    const startTimeMs = new Date(scale.start).getTime() || currentTime;
    const durationDays = Number(scale.duration) || 0;
    const scaleEndMs = getCalendarDurationEnd(scale.start, durationDays);
    const elapsedTimeEndMs = Math.min(currentTime, scaleEndMs);
    const scaleGoalMs = Object.values(state.tasks).reduce((sum, task) => {
      return sum + getProgressGoal(task, scale.id) * 1000;
    }, 0);
    const totalWorkableMs = getWorkableTimeBetween(startTimeMs, scaleEndMs, agendaData);
    const usedWorkableMs = getWorkableTimeBetween(startTimeMs, elapsedTimeEndMs, agendaData);
    const workableTimePercentage = totalWorkableMs > 0
      ? Math.min(100, (usedWorkableMs / totalWorkableMs) * 100)
      : 0;
    const rawElapsedMs = Object.values(state.tasks).reduce((sum, task) => {
      const elapsed = getProgressElapsed(task, scale.id);
      const goal = getProgressGoal(task, scale.id);
      return sum + (Math.min(elapsed, goal) * 1000);
    }, 0);


    const initialFreeTimeMs = totalWorkableMs - scaleGoalMs;            // may be negative
    const currentFreeTimeMs = getScaleFreeTimeMs(scale, agendaData);    // may be negative
    const freeTimeUsedMs = initialFreeTimeMs - currentFreeTimeMs;       // may be negative
    const freeTimeUsedPercentage = initialFreeTimeMs > 0
      ? Math.min(100, Math.max(0, (freeTimeUsedMs / initialFreeTimeMs) * 100))
      : (freeTimeUsedMs > 0 ? 100 : 0);

    const requiredElapsedForFreeTimePercentage = (freeTimeUsedPercentage / 100) * totals.goal;
    const additionalElapsedNeeded = requiredElapsedForFreeTimePercentage - totals.elapsed;
    const additionalElapsedNeededMs = additionalElapsedNeeded * 1000;

    let blocks = timeScaleContainer.querySelectorAll(".time-scale-progress-block");
    blocks.forEach((block) => {
      const label = block.dataset.progressLabel;
      let progressBarFill = block.querySelector(".progress-bar-fill");
      const valueLabel = block.querySelector(".time-scale-progress-value");
      const summaryLabel = block.querySelector(".time-scale-progress-remaining");
      const expandedLabel = block.querySelector(".time-scale-progress-expanded");
      const progressIndicator = block.querySelector(".time-scale-progress-bar");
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
          progressBarFill.style.left = "0%";
          progressBarFill.style.width = `${Math.min(100, taskPercentage)}%`;
          progressBarFill.style.backgroundColor = "";
          break;
        }
        case "Pace": {
          const catchUpPercent = totals.goal > 0 ? Math.min(100, Math.abs(additionalElapsedNeededMs) / (totals.goal * 1000) * 100) : 0;
          const directionIsPositive = additionalElapsedNeededMs <= 0;
          const fillWidth = Math.max(0, catchUpPercent);
          const paceDifference = Math.abs(additionalElapsedNeededMs) > 0 ? formatDuration(Math.abs(additionalElapsedNeededMs)) : "0s";
          const paceStatus = additionalElapsedNeededMs >= 5 * 60 * 1000 ? "Need to work" : additionalElapsedNeededMs <= -5 * 60 * 1000 ? "Ahead of pace" : "On track";

          progressBarFill.classList.remove("positive", "negative");
          progressBarFill.classList.add(directionIsPositive ? "positive" : "negative");
          progressBarFill.style.width = `${fillWidth}%`;
          progressBarFill.style.backgroundColor = additionalElapsedNeededMs > 0 ? "orange" : additionalElapsedNeededMs < 0 ? "#2ecc71" : "";
          valueLabel.textContent = paceDifference;
          summaryLabel.textContent = "";
          expandedLabel.textContent = paceStatus;
          circlePercentage = catchUpPercent;
          break;
        }
        case "Needed pace to complete": {
          const DEFAULT_GREEN_HUE = 80;
          const trueCurrentFreeTimeMs = currentFreeTimeMs;
          const remainingWorkMs = Math.max(0, scaleGoalMs - rawElapsedMs);
          const baselineRatio = initialFreeTimeMs > 0 ? (scaleGoalMs / initialFreeTimeMs) : 0;

          let ratioStr = "0x";
          let ratio = 0;

          if (remainingWorkMs === 0) {
            ratioStr = "0x";
            ratio = 0;
          } else if (trueCurrentFreeTimeMs <= 0) {
            ratioStr = "∞";
            ratio = Infinity;
          } else {
            ratio = remainingWorkMs / trueCurrentFreeTimeMs;
            ratioStr = `${Number(ratio.toFixed(2))}x`;
          }

          const wiggleRoomStr = trueCurrentFreeTimeMs < 0 ? `-${formatDuration(Math.abs(trueCurrentFreeTimeMs))}` : formatDuration(trueCurrentFreeTimeMs);
          valueLabel.textContent = ratioStr;
          summaryLabel.textContent = `${wiggleRoomStr} free`;
          expandedLabel.textContent = `${formatDuration(remainingWorkMs)} work remaining`;

          progressBarFill.style.transition = "width 0.3s ease, background-color 0.3s ease";
          progressBarFill.style.left = "0%";

          const fillPercentage = remainingWorkMs === 0 ? 0 : (ratio === Infinity ? 100 : (ratio / (ratio + 1)) * 100);
          circlePercentage = fillPercentage;
          progressBarFill.style.width = `${fillPercentage}%`;

          if (trueCurrentFreeTimeMs < 0) {
            progressBarFill.style.backgroundColor = "darkred";
          } else if (baselineRatio > 0) {
            const relativeRatio = ratio / baselineRatio;
            const hueDrop = Math.max(0, relativeRatio - 1) * (DEFAULT_GREEN_HUE / 2);
            const hue = Math.max(0, DEFAULT_GREEN_HUE - hueDrop);
            progressBarFill.style.backgroundColor = `hsl(${hue}, 100%, 45%)`;
          } else {
            progressBarFill.style.backgroundColor = `hsl(${DEFAULT_GREEN_HUE}, 100%, 45%)`; // FIXED: was a literal "DEFAULT_GREEN_HUE" string
          }
          break;
        }
        case "Free time used": {
          valueLabel.textContent = `${freeTimeUsedPercentage.toFixed(1)}%`;
          const wiggleRoomStr = currentFreeTimeMs < 0 ? `-${formatDuration(Math.abs(currentFreeTimeMs))}` : formatDuration(currentFreeTimeMs);
          summaryLabel.textContent = `${wiggleRoomStr} free left`;
          expandedLabel.textContent = `${formatDuration(freeTimeUsedMs)} / ${formatDuration(Math.max(0, initialFreeTimeMs))}`;
          circlePercentage = freeTimeUsedPercentage;
          progressBarFill.style.left = "0%";
          progressBarFill.style.width = `${Math.min(100, freeTimeUsedPercentage)}%`;
          progressBarFill.style.backgroundColor = currentFreeTimeMs < 0 ? "darkred" : "";
          break;
        }
        case "Time": {
          valueLabel.textContent = `${workableTimePercentage.toFixed(1)}%`;
          summaryLabel.textContent = `${formatDuration(Math.max(0, totalWorkableMs - usedWorkableMs))} left`;
          expandedLabel.textContent = `${formatDuration(usedWorkableMs)} / ${formatDuration(totalWorkableMs)}`;
          circlePercentage = workableTimePercentage;
          progressBarFill.style.left = "0%";
          progressBarFill.style.width = `${workableTimePercentage}%`;
          progressBarFill.style.backgroundColor = "";
          break;
        }
      }
      if (progressIndicator && progressBarFill) {
        const indicatorLabel = label === "Needed pace to complete" ? valueLabel.textContent : null;
        updateProgressIndicator(
          progressIndicator,
          circlePercentage,
          getComputedStyle(progressBarFill).backgroundColor,
          indicatorLabel
        );
      }
    });

    const streakCount = getTimeScaleStreak(scale.id) + (taskPercentage >= 100 ? 1 : 0);
    const streakBadge = timeScaleContainer.querySelector(".streak-badge");
    if (streakBadge) {
      streakBadge.classList.toggle("active", streakCount > 0);
      streakBadge.classList.toggle("inactive", streakCount === 0);
      const streakNumber = streakBadge.querySelector(".streak-number");
      if (streakNumber) streakNumber.textContent = streakCount;
      const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
      streakBadge.classList.toggle("completed", isCompleted);
    }
  });
}

let lastTick = performance.now();
let timeScalesRenderInterval = setInterval(()=>{
  let now = performance.now();
  if (now - lastTick > 5000) hasSyncedWithFirebase = false;
  lastTick = now;
  UpdateTimeScalesRender();
}, 1000);

function resetTimes(){
  let dateTemp = new Date(); dateTemp.setHours(0, 0, 0, 0);
  Object.values(state.timeScales).forEach((scale)=>{ scale.start = dateTemp.toISOString() })

  let runningTask = null;
  Object.values(state.tasks).forEach((task)=>{
    Object.keys(task.times).forEach((scaleId)=>{ 
        task.times[scaleId].elapsed = 0;
        task.times[scaleId].sessions = 0;
    })
    if (task.running) runningTask = task;
  })

  if (runningTask) {
    startTime = new Date().getTime();
    startCounters = JSON.parse(JSON.stringify(runningTask.times));
  } else { startCounters = null; }

  Save(true); RenderTasks(); RenderTimeScales(); RenderAgenda();
}

const getCellBgStyles = (busy, totalSecondsWorked, requiredMs = 0) => {
  const hasWork = totalSecondsWorked > 0;
  const percent = hasWork ? Math.min(1, totalSecondsWorked / 900) : 0;
  const requiredPercent = Math.min(100, Math.max(0, requiredMs / 900000 * 100));
  const greenColor = `rgb(76, 255, 80)`;
  const requiredColor = `hsla(30, 100%, 50%, 0.51)`;
  const requiredBackground = requiredPercent > 0
    ? `linear-gradient(to top, ${requiredColor} 0%, ${requiredColor} ${requiredPercent}%, transparent ${requiredPercent}%, transparent 100%)`
    : '';
  let styles = {};

  if (busy && hasWork) { 
    const workPercentage = percent * 100;
    const sidePercentage = (100 - workPercentage) / 2;
    const bgStyle = `
      repeating-linear-gradient(45deg, rgba(240, 128, 128, 0.8) 0px, rgba(240, 128, 128, 0.8) 8px, transparent 8px, transparent 16px),
      linear-gradient(90deg, lightcoral 0%, lightcoral ${sidePercentage}%, ${greenColor} ${sidePercentage}%, ${greenColor} ${sidePercentage + workPercentage}%, lightcoral ${sidePercentage + workPercentage}%, lightcoral 100%)
    `;
    styles = { background: bgStyle, backgroundColor: '' }; 
  }
  else if (busy) { styles = { background: '', backgroundColor: 'lightcoral' }; } 
  else if (hasWork) {
    const workBackground = `linear-gradient(90deg, transparent 0%, transparent calc(50% - ${percent * 50}%), ${greenColor} calc(50% - ${percent * 50}%), ${greenColor} calc(50% + ${percent * 50}%), transparent calc(50% + ${percent * 50}%), transparent 100%)`;
    styles = { background: requiredBackground ? `${requiredBackground}, ${workBackground}` : workBackground, backgroundColor: 'transparent' };
  }
  else { styles = { background: requiredBackground, backgroundColor: 'transparent' }; }
  
  return styles;
};

function getPastRequiredSlots(agendaData, overflowJobs) {
  const nowMs = Date.now();
  const pastRequiredSlotMs = new Map();
  if (!overflowJobs || overflowJobs.length === 0) return pastRequiredSlotMs;

  let activeJobs = overflowJobs.map(job => ({ ...job }));
  let timeMarker = nowMs;
  const earliestCycleStart = Math.min(...activeJobs.map(j => j.cycleStartMs));

  while (timeMarker > earliestCycleStart && activeJobs.length > 0) {
    let markerDate = new Date(timeMarker);
    let minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
    let slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
    let slotStartTime = slotStart.getTime();

    if (timeMarker === slotStartTime) { timeMarker -= 1; continue; }

    const slotEndTime = timeMarker;
    const timeInThisSlot = slotEndTime - Math.max(slotStartTime, earliestCycleStart);

    activeJobs = activeJobs.filter(job => job.cycleStartMs < slotEndTime);
    if (activeJobs.length === 0) break;

    let currentSlotIso = getSafeIsoString(slotStart);
    let agendaItem = agendaData[currentSlotIso];
    let isBusy = agendaItem ? agendaItem.busy : false;

    let workedInSlotMs = 0;
    if (agendaItem && agendaItem.tasksWorked) {
      workedInSlotMs = Object.values(agendaItem.tasksWorked).reduce((sum, val) => sum + val, 0) * 1000;
    }

    if (!isBusy) {
      let capacity = Math.max(0, timeInThisSlot - workedInSlotMs);
      let allocatedInSlot = 0;

      while (capacity > 0 && activeJobs.length > 0) {
        const primaryJob = activeJobs[0];
        const alloc = Math.min(capacity, primaryJob.amountMs);

        // FIXED: only reduce the job being worked on
        primaryJob.amountMs -= alloc;

        capacity -= alloc;
        allocatedInSlot += alloc;

        activeJobs = activeJobs.filter(j => j.amountMs > 0);
      }

      if (allocatedInSlot > 0) {
        pastRequiredSlotMs.set(currentSlotIso, allocatedInSlot);
      }
    }

    timeMarker -= timeInThisSlot;
  }

  return pastRequiredSlotMs;
}

function updateCurrentTimeLine(agendaData = previewAgenda || state.agenda) {
  const container = document.getElementById("root-agenda");
  const table = document.getElementById("agenda-table");
  if (!container || !table) return;

  let line = document.getElementById("current-time-line");
  if (!line) {
    line = document.createElement("div");
    line.id = "current-time-line";
    line.title = "Current time";
    line.setAttribute("aria-label", "Current time line");
    line.style.position = "absolute";
    line.style.height = "2px";
    line.style.backgroundColor = "#ff4d4d";
    line.style.pointerEvents = "auto";
    line.style.zIndex = "50";
    line.style.cursor = "help";
    line.innerHTML = '<div style="width: 8px; height: 8px; background: #ff4d4d; border-radius: 50%; position: absolute; top: -3px; left: -4px;"></div>';
    
    container.style.position = "relative"; 
    container.appendChild(line);
  }

  const now = new Date();
  const todayStr = now.toDateString();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const slotIndex = (hour * 4) + Math.floor(minute / 15);
  const row = table.rows[slotIndex + 1]; 

  if (row) {
    const remainderMinutes = minute % 15;
    const percentDown = remainderMinutes / 15;
    const exactY = table.offsetTop + row.offsetTop + (row.offsetHeight * percentDown);
    
    let targetCell = null;
    
    for (let i = 1; i < row.cells.length; i++) {
      const cellIso = row.cells[i].dataset.iso;
      if (cellIso && new Date(cellIso).toDateString() === todayStr) {
        targetCell = row.cells[i];
        break;
      }
    }

    if (targetCell) {
      line.style.display = "block";
      line.style.top = exactY + "px";
      line.style.left = (table.offsetLeft + targetCell.offsetLeft) + "px";
      line.style.width = targetCell.offsetWidth + "px";
    } else {
      line.style.display = "none";
    }
  } else {
    line.style.display = "none";
  }

  const freeTimeLimitColor = "#ff9800";

  const firstAgendaCell = table.querySelector("[data-iso]");
  if (!firstAgendaCell) return;
  const agendaStartDate = getCalendarDayStart(new Date(firstAgendaCell.dataset.iso));
  const agendaStartMs = agendaStartDate.getTime();
  const agendaDays = table.querySelectorAll(".agenda-date-header").length;
  const agendaEndMs = getCalendarDurationEnd(agendaStartDate, agendaDays);
  
  container.querySelectorAll(".zero-free-time-line").forEach(line => {
    line.dataset.scaleNames = "";
    line.dataset.deadlineDates = "";
    line.dataset.impossible = "false";
    line.dataset.limitTimeMs = String(Infinity);
  });

  const simResult = simulateWorkAllocation(agendaData, agendaEndMs);
  const pastResult = getPastRequiredSlots(agendaData, simResult.overflowJobs);

  pastResult.forEach((val, key) => {
    simResult.requiredSlotMs.set(key, val);
  });
  window.currentRequiredSlots = simResult.requiredSlotMs;

  container.querySelectorAll(".agenda-cell").forEach(cell => {
    const iso = cell.dataset.iso;
    const agendaItem = agendaData[iso];
    const busy = agendaItem ? agendaItem.busy : false;
    const totalSecondsWorked = agendaItem && agendaItem.tasksWorked
      ? Object.values(agendaItem.tasksWorked).reduce((sum, value) => sum + value, 0)
      : 0;
    const bg = getCellBgStyles(busy, totalSecondsWorked, simResult.requiredSlotMs.get(iso) || 0);
    if (cell.style.background !== bg.background) cell.style.background = bg.background;
    if (cell.style.backgroundColor !== bg.backgroundColor) cell.style.backgroundColor = bg.backgroundColor;
  });

  const renderedLineKeys = new Set();
  const renderFreeTimeLimit = (scaleNames, zeroTimeMs, cycleEndLabels, isImpossible = false) => {
    if (!zeroTimeMs || zeroTimeMs < agendaStartMs || zeroTimeMs >= agendaEndMs) return;

    const zeroDate = new Date(zeroTimeMs);
    const zHour = zeroDate.getHours();
    const zMinute = zeroDate.getMinutes();
    const zSlotIndex = (zHour * 4) + Math.floor(zMinute / 15);
    const zRow = table.rows[zSlotIndex + 1];
    if (!zRow) return;

    const zRemainderMinutes = zMinute % 15;
    const zPercentDown = zRemainderMinutes / 15;
    const zExactY = table.offsetTop + zRow.offsetTop + (zRow.offsetHeight * zPercentDown);
    const zeroDateStr = zeroDate.toDateString();
    const zTargetCell = Array.from(zRow.cells).slice(1).find(cell => {
      const cellIso = cell.dataset.iso;
      return cellIso && new Date(cellIso).toDateString() === zeroDateStr;
    });
    if (!zTargetCell) return;

    const lineKey = `${zeroDate.getFullYear()}-${zeroDate.getMonth()}-${zeroDate.getDate()}`;
    renderedLineKeys.add(lineKey);
    const existingLine = container.querySelector(`[data-free-time-key="${lineKey}"]`);
    const updateLineDescription = (line, names, endDates, impossible) => {
      const scaleLabel = names.join(" and ");
      const deadlineLabel = endDates.join(", ");
      line.classList.toggle("impossible-free-time-line", impossible);
      line.dataset.impossible = String(impossible);
      line.title = impossible
        ? `Impossible combined free-time limit for ${scaleLabel}. Required work will not fit before the applicable deadline${endDates.length > 1 ? "s" : ""} (${deadlineLabel}).`
        : `Combined free-time limit for ${scaleLabel} — start working here to reach the goals by ${deadlineLabel}.`;
      line.setAttribute("aria-label", impossible
        ? `Impossible combined free-time limit for ${scaleLabel}`
        : `Combined free-time limit for ${scaleLabel}`);
    };

    if (existingLine) {
      const existingLimitTimeMs = Number(existingLine.dataset.limitTimeMs);
      if (zeroTimeMs > existingLimitTimeMs) return;

      const endDates = Array.isArray(cycleEndLabels) ? cycleEndLabels : [new Date(cycleEndLabels).toLocaleDateString("en-GB")];
      if (zeroTimeMs < existingLimitTimeMs) {
        existingLine.dataset.scaleNames = scaleNames.join("|");
        existingLine.dataset.deadlineDates = endDates.join("|");
        existingLine.dataset.limitTimeMs = String(zeroTimeMs);
        updateLineDescription(existingLine, scaleNames, endDates, isImpossible);
        existingLine.style.top = zExactY + "px";
        existingLine.style.left = (table.offsetLeft + zTargetCell.offsetLeft) + "px";
        existingLine.style.width = zTargetCell.offsetWidth + "px";
        return;
      }

      const mergedScaleNames = [...new Set([...existingLine.dataset.scaleNames.split("|").filter(Boolean), ...scaleNames])];
      existingLine.dataset.scaleNames = mergedScaleNames.join("|");
      const mergedEndDates = existingLine.dataset.deadlineDates.split("|").filter(Boolean);
      endDates.forEach(endDate => {
        if (!mergedEndDates.includes(endDate)) mergedEndDates.push(endDate);
      });
      existingLine.dataset.deadlineDates = mergedEndDates.join("|");
      updateLineDescription(existingLine, mergedScaleNames, mergedEndDates, isImpossible || existingLine.dataset.impossible === "true");
      return;
    }

    const zeroLine = document.createElement("div");
    zeroLine.className = "zero-free-time-line";
    zeroLine.dataset.freeTimeKey = lineKey;
    zeroLine.dataset.scaleNames = scaleNames.join("|");
    zeroLine.dataset.impossible = "false";
    zeroLine.dataset.limitTimeMs = String(zeroTimeMs);
    const endDates = Array.isArray(cycleEndLabels) ? cycleEndLabels : [new Date(cycleEndLabels).toLocaleDateString("en-GB")];
    zeroLine.dataset.deadlineDates = endDates.join("|");
    updateLineDescription(zeroLine, scaleNames, endDates, isImpossible);
    zeroLine.style.position = "absolute";
    zeroLine.style.height = "2px";
    zeroLine.style.backgroundColor = freeTimeLimitColor;
    zeroLine.style.pointerEvents = "auto";
    zeroLine.style.zIndex = "49";
    zeroLine.style.cursor = "help";
    zeroLine.style.top = zExactY + "px";
    zeroLine.style.left = (table.offsetLeft + zTargetCell.offsetLeft) + "px";
    zeroLine.style.width = zTargetCell.offsetWidth + "px";
    container.appendChild(zeroLine);
  };

  const markersByDate = {};

  simResult.markers.forEach(marker => {
    const dateKey = getLocalYYYYMMDD(new Date(marker.limitTimeMs));
    if (!markersByDate[dateKey]) {
      markersByDate[dateKey] = {
        limitTimeMs: marker.limitTimeMs,
        scaleNames: new Set([marker.scaleName]),
        cycleEndDates: new Set([getLocalYYYYMMDD(new Date(marker.cycleEndMs))]),
        impossible: marker.impossible
      };
    } else {
      const current = markersByDate[dateKey];
      current.limitTimeMs = Math.min(current.limitTimeMs, marker.limitTimeMs);
      current.scaleNames.add(marker.scaleName);
      current.cycleEndDates.add(getLocalYYYYMMDD(new Date(marker.cycleEndMs)));
      current.impossible = current.impossible || marker.impossible;
    }
  });

  Object.values(markersByDate).forEach(marker => {
    renderFreeTimeLimit(
      Array.from(marker.scaleNames),
      marker.limitTimeMs,
      Array.from(marker.cycleEndDates).map(date => new Date(date).toLocaleDateString("en-GB")),
      marker.impossible
    );
  });

  container.querySelectorAll(".zero-free-time-line").forEach(line => {
    if (!renderedLineKeys.has(line.dataset.freeTimeKey)) line.remove();
  });
}

function RenderAgenda() { 
  const container = document.getElementById("root-agenda");
  
  const earliestStart = Object.values(state.timeScales).reduce((min, scale) => {
    const scaleStart = new Date(scale.start).getTime();
    return scaleStart < min ? scaleStart : min;
  }, Infinity);

  const baseDate = addCalendarDays(getCalendarDayStart(new Date(earliestStart)), agendaOffsetDays);

  const getTimestamp = (dayOffset, timeOffset) => {
    const slotDate = addCalendarDays(baseDate, dayOffset);
    slotDate.setMinutes(timeOffset * 15);
    return slotDate.getTime();
  };

  container.innerHTML = `
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
      <h3 style="margin: 0;">Agenda</h3>
      <div style="display: flex; gap: 5px;">
        <button id="btn-mode-busy" class="btn ${agendaMode === 'busy' ? 'btn-primary' : 'btn-secondary'} btn-sm" style="padding: 2px 10px;" onclick="setAgendaMode('busy')">Busy</button>
        <button id="btn-mode-work" class="btn ${agendaMode === 'work' ? 'btn-primary' : 'btn-secondary'} btn-sm" style="padding: 2px 10px;" onclick="setAgendaMode('work')">Work</button>
      </div>
      <div style="display: flex; gap: 5px;">
        <button class="btn btn-secondary btn-sm" style="padding: 2px 10px;" onclick="shiftAgenda(-1)">←</button>
        <button class="btn btn-secondary btn-sm" style="padding: 2px 10px;" onclick="shiftAgenda('reset')">Reset</button>
        <button class="btn btn-secondary btn-sm" style="padding: 2px 10px;" onclick="shiftAgenda(1)">→</button>
      </div>
    </div>
    <table id="agenda-table" style="user-select: none;">
      ${(() => {
        const longestScaleLengthDays = Object.values(state.timeScales).reduce((max, scale) => Math.max(max, scale.duration), 0);
        let html_output = '';
        const headerCells = ['<th class="agenda-top-left-empty"></th>'];

        for (let j = 0; j < longestScaleLengthDays; j++) {
          const currentDate = addCalendarDays(baseDate, j);
          headerCells.push(`<th class="agenda-date-header">${currentDate.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })}</th>`);
        }
        html_output += `<tr>${headerCells.join("")}</tr>`;

        for (let i = 0; i < 24 * 4; i++) {
          const isFullHour = i % 4 === 0;
          const timeLabel = new Date(0, 0, 0, Math.floor(i / 4), (i % 4) * 15).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
          const rowCells = [`<td class="agenda-time-label ${isFullHour ? "agenda-time-label-full-hour" : ""}">${isFullHour ? timeLabel : ""}</td>`];

          for (let j = 0; j < longestScaleLengthDays; j++) {
            const timestamp = getTimestamp(j, i);
            const isoString = getSafeIsoString(new Date(timestamp));
            
            const agendaItem = state.agenda[isoString];
            let totalSecondsWorked = 0; let busy = false;
            if (agendaItem) {
              busy = agendaItem.busy;
              if (agendaItem.tasksWorked) totalSecondsWorked = Object.values(agendaItem.tasksWorked).reduce((sum, val) => sum + val, 0);
            }
            
            const requiredMs = window.currentRequiredSlots ? window.currentRequiredSlots.get(isoString) || 0 : 0;
            const bg = getCellBgStyles(busy, totalSecondsWorked, requiredMs);
            let inlineStyleStr = bg.background ? `background: ${bg.background};` : `background-color: ${bg.backgroundColor};`;
            if (bg.borderLeft) inlineStyleStr += ` border-left: ${bg.borderLeft}; border-right:${bg.borderRight};`;
            
            rowCells.push(`<td class="agenda-cell" data-day="${j}" data-time="${i}" data-iso="${isoString}" style="border-top: ${isFullHour ? "3" : "1"}px solid black; ${inlineStyleStr}"></td>`);
          }
          html_output += `<tr>${rowCells.join("")}</tr>`;
        }
        return html_output;
      })()}
    </table>
  `;

  const busyBtn = document.getElementById("btn-mode-busy");
  if (busyBtn) {
    Tooltip.bind(busyBtn, `
      <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 6px; border-bottom: 1px solid #eee; padding-bottom: 4px;">Busy Mode</div>
      <p style="margin: 0; font-size: 0.9em; line-height: 1.4; color: #444;">Click and drag over slots to block out sleep, commitments, or unavailable hours. These are subtracted from your available workable time.</p>
    `);
  }

  const workBtn = document.getElementById("btn-mode-work");
  if (workBtn) {
    Tooltip.bind(workBtn, `
      <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 6px; border-bottom: 1px solid #eee; padding-bottom: 4px;">Work Mode</div>
      <p style="margin: 0; font-size: 0.9em; line-height: 1.4; color: #444;">Click and drag over slots to retroactively add or remove logged work for any task, adjusting both elapsed progress and the visual agenda.</p>
    `);
  }

  buildAgendaSelector();
  attachAgendaSlotTooltipHandlers();
  updateCurrentTimeLine();
  if (!window.timeLineInterval) {
    window.timeLineInterval = setInterval(updateCurrentTimeLine, 1000);
  }
}

function attachAgendaSlotTooltipHandlers() {
  document.querySelectorAll(".agenda-cell").forEach((cell) => {
    Tooltip.bind(cell, (el) => {
      const slotIso = el.dataset.iso;
      const agendaItem = state.agenda[slotIso] || { tasksWorked: {} };
      const workedEntries = Object.entries(agendaItem.tasksWorked || {}).sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0));
      const totalWorkedSeconds = workedEntries.reduce((sum, [, seconds]) => sum + (Number(seconds) || 0), 0);

      if (totalWorkedSeconds <= 0) return null;

      const slotDate = new Date(slotIso);
      const slotLabel = slotDate.toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

      const slotDurationSeconds = 15 * 60;
      const taskRows = workedEntries.map(([taskId, seconds]) => {
        const task = state.tasks[taskId];
        const taskName = task ? task.name : "Unknown job";
        const taskSeconds = Number(seconds) || 0;
        const taskPercentage = Math.min(100, (taskSeconds / slotDurationSeconds) * 100);
        const taskHue = (Math.min(100, Math.max(0, taskPercentage)) / 100) * 120;
        return `
          <div class="tt-task-row" style="margin-bottom: 2px;">
            <span style="font-weight: 500; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${taskName}</span>
            <span style="color: #666;">${formatDuration(taskSeconds * 1000)} · ${taskPercentage.toFixed(1)}%</span>
          </div>
          <div class="tt-progress-bar" style="margin: 0 0 10px 0;">
            <div class="tt-progress-fill" style="width: ${taskPercentage}%; background-color: hsl(${taskHue}, 100%, 45%);"></div>
          </div>
        `;
      }).join("");

      const totalPercentage = Math.min(100, (totalWorkedSeconds / slotDurationSeconds) * 100);
      const totalHue = Math.min(120, (totalPercentage / 100) * 120);

      return `
        <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 6px;">
          ${slotLabel}
        </div>
        <div class="tt-task-row" style="font-weight: bold; margin-bottom: 8px;">
          <span>Work done</span>
          <span>${formatDuration(totalWorkedSeconds * 1000)} · ${totalPercentage.toFixed(1)}%</span>
        </div>
        <div class="tt-progress-bar" style="margin-bottom: 12px; height: 10px;">
          <div class="tt-progress-fill" style="width: ${totalPercentage}%; background-color: hsl(${totalHue}, 100%, 45%);"></div>
        </div>
        ${taskRows}
      `;
    });
  });
}

const getDataFromCell = (cell) => {
  const day = parseInt(cell.dataset.day, 10);
  const time = parseInt(cell.dataset.time, 10);
  const iso = cell.dataset.iso;
  const existingSlot = state.agenda[iso];
  return { day, time, iso, busy: existingSlot ? existingSlot.busy : false };
}

const isinBox = (target, side1, side2) => {
  return (target.day >= Math.min(side1.day, side2.day) && target.day <= Math.max(side1.day, side2.day) && target.time >= Math.min(side1.time, side2.time) && target.time <= Math.max(side1.time, side2.time))
}

let previewAgenda = null; // non-null only while dragging in busy mode

let agendaMode = 'busy';
window.setAgendaMode = (mode) => { agendaMode = mode; RenderAgenda(); };

const SLOT_SECONDS = 15 * 60;

function getWorkEditCapacity(taskId, isos, add) {
  return isos.reduce((total, iso) => {
    const slot = state.agenda[iso];
    const taskWork = Math.max(0, Number(slot?.tasksWorked?.[taskId]) || 0);
    if (!add) return total + taskWork;

    const totalWork = Object.values(slot?.tasksWorked || {}).reduce(
      (sum, seconds) => sum + Math.max(0, Number(seconds) || 0),
      0
    );
    return total + Math.max(0, SLOT_SECONDS - totalWork);
  }, 0);
}

function applyWorkEdit(taskId, isos, add, deltaSec, agendaOnly = false) {
  const task = state.tasks[taskId];
  if (!task || !isos.length || !(deltaSec > 0)) return;
  const sign = add ? 1 : -1;
  let remaining = deltaSec;
  const capacities = isos.map(iso => {
    const slot = state.agenda[iso];
    if (!add) return Math.max(0, Number(slot?.tasksWorked?.[taskId]) || 0);
    const total = Object.values(slot?.tasksWorked || {}).reduce(
      (sum, seconds) => sum + Math.max(0, Number(seconds) || 0),
      0
    );
    return Math.max(0, SLOT_SECONDS - total);
  });
  const allocations = capacities.map(() => 0);
  let activeIndices = capacities.map((capacity, index) => capacity > 0 ? index : -1).filter(index => index >= 0);

  while (remaining > 0 && activeIndices.length) {
    const share = remaining / activeIndices.length;
    let allocated = 0;
    activeIndices.forEach(index => {
      const amount = Math.min(share, capacities[index] - allocations[index]);
      allocations[index] += amount;
      allocated += amount;
    });
    remaining -= allocated;
    activeIndices = activeIndices.filter(index => capacities[index] - allocations[index] > 0);
  }

  const edits = isos.map((iso, index) => ({ iso, amount: allocations[index] })).filter(edit => edit.amount > 0);
  edits.forEach(({ iso, amount }) => {
    const slot = state.agenda[iso] || (state.agenda[iso] = { iso, busy: false, tasksWorked: {} });
    if (!slot.tasksWorked) slot.tasksWorked = {};
    const current = Math.max(0, Number(slot.tasksWorked[taskId]) || 0);
    slot.tasksWorked[taskId] = add ? current + amount : current - amount;
  });

  if (agendaOnly) return;

  const realStats = Object.values(state.statistics).filter(isRealProgressStat);
  const statDelta = new Map();

  edits.forEach(({ iso, amount }) => {
    const t = new Date(iso).getTime();

    Object.values(state.timeScales).forEach(scale => {
      const start = new Date(scale.start).getTime();
      if (t >= start && t < getCalendarDurationEnd(scale.start, scale.duration)) {
        if (task.times[scale.id]) {
          task.times[scale.id].elapsed = Math.max(0, Math.round((Number(task.times[scale.id].elapsed) || 0) + sign * amount));
        }
      }
    });

    realStats.forEach(stat => {
      const start = new Date(stat.start).getTime();
      if (t >= start && t < getCalendarDurationEnd(stat.start, stat.duration)) {
        statDelta.set(stat, (statDelta.get(stat) || 0) + sign * amount);
      }
    });
  });

  statDelta.forEach((delta, stat) => {
    const entry = (stat.tasks || []).find(x => x.id === taskId);
    if (!entry) return;
    const raw = entry.rawElapsed !== undefined ? Number(entry.rawElapsed) : Number(entry.elapsed) || 0;
    entry.rawElapsed = Math.max(0, Math.round(raw + delta));
    if (!entry.isHabit) entry.elapsed = Math.max(0, Math.round((Number(entry.elapsed) || 0) + delta));
  });
}

function openWorkEditModal(isos) {
  isos = [...isos].sort();
  const tasks = Object.values(state.tasks).sort((a, b) => a.order - b.order);
  if (!tasks.length) { alert("Create a task first."); return; }

  const def = isos.length * SLOT_SECONDS;
  const escapeName = (n) => String(n).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  document.getElementById("modal-title").innerText = `Edit work (${isos.length} slot${isos.length > 1 ? 's' : ''})`;
  document.getElementById("modal-body").innerHTML = `
    <div class="form-group">
      <label>Task</label>
      <select id="work-edit-task">
        ${tasks.map(t => `<option value="${t.id}">${escapeName(t.name)}${t.running ? ' (running)' : ''}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label><input type="radio" name="work-edit-action" value="add" checked> I worked on this task during these slots</label>
      <label><input type="radio" name="work-edit-action" value="remove"> I did NOT work on this task during these slots</label>
    </div>
    <div class="form-group">
      <label>Amount of work to add / remove</label>
      <input type="text" class="duration-input" id="work-edit-duration" value="${formatDurationInput(def)}" placeholder="e.g. 1h 30min" aria-label="Amount of work">
      <small class="duration-input-help">Use h, min, and s as needed (e.g. 1h 30min 15s). Bare numbers mean minutes, or seconds after minutes.</small>
      <p style="font-size: 0.85em; color: #666; margin: 6px 0 0;">
        This amount updates the task's elapsed time and the agenda. Enable the option below to leave task times unchanged.
      </p>
      <p id="work-edit-available" style="font-size: 0.85em; color: #777; margin: 6px 0 0;"></p>
      <label style="display: flex; align-items: center; gap: 6px; margin-top: 10px; font-size: 0.85em; color: #777;">
        <input type="checkbox" id="work-edit-agenda-only">
        Only update the agenda (leave task times unchanged)
      </label>
    </div>
    <div class="form-group" id="warning-field-modal" style="display:none;">
      <p style="color: red;" id="warning-modal"></p>
    </div>
  `;

  attachDurationInputGuards(document.getElementById("modal-body"));

  const updateAvailableWork = () => {
    const taskId = document.getElementById("work-edit-task").value;
    const add = document.querySelector('input[name="work-edit-action"]:checked').value === 'add';
    const available = getWorkEditCapacity(taskId, isos, add);
    document.getElementById("work-edit-available").innerText =
      `Maximum ${add ? "available to add" : "work to remove"} for this task: ${formatDuration(available * 1000)}`;
  };
  document.getElementById("work-edit-task").addEventListener("change", updateAvailableWork);
  document.querySelectorAll('input[name="work-edit-action"]').forEach(input => {
    input.addEventListener("change", updateAvailableWork);
  });
  updateAvailableWork();

  document.getElementById("btn-submit").innerText = "Apply";
  document.getElementById("btn-submit").onclick = function () {
    const taskId = document.getElementById("work-edit-task").value;
    const add = document.querySelector('input[name="work-edit-action"]:checked').value === 'add';
    const delta = readDurationInput("work-edit-duration");
    if (delta === null) return;
    const agendaOnly = document.getElementById("work-edit-agenda-only").checked;

    const warn = (msg) => {
      document.getElementById("warning-modal").innerText = msg;
      document.getElementById("warning-field-modal").style.display = "block";
    };
    if (state.tasks[taskId]?.running) { warn("Please stop this task before editing its work."); return; }
    if (delta <= 0) { warn("Please enter an amount greater than zero."); return; }
    const available = getWorkEditCapacity(taskId, isos, add);
    if (delta > available) {
      warn(`You can only ${add ? "add" : "remove"} up to ${formatDuration(available * 1000)} for this task in the selected slots.`);
      return;
    }

    applyWorkEdit(taskId, isos, add, delta, agendaOnly);
    Save(true);
    closeModal("modal");
    RenderTasks(); RenderTimeScales(); RenderAgenda();
  };
  openModal("modal");
}
window.openWorkEditModal = openWorkEditModal;

function buildAgendaSelector() {
  const table = document.getElementById("agenda-table");
  let startCellData = null; let currentHoverData = null;

  // Clear anything left over if the agenda was re-rendered mid-drag
  previewAgenda = null;
  isEditingAgenda = false;

  const showPreview = () => {
    previewAgenda = getPreviewAgenda(startCellData, currentHoverData);
    updateCurrentTimeLine();
    UpdateTimeScalesRender();
  };

  const getPreviewAgenda = (start, current) => {
    let previewAgenda = JSON.parse(JSON.stringify(state.agenda));
    document.querySelectorAll('.agenda-cell').forEach(cell => {
      const cellData = getDataFromCell(cell);
      if (isinBox(cellData, start, current)) {
        if (!start.busy) {
          if (previewAgenda[cellData.iso]) previewAgenda[cellData.iso].busy = true;
          else previewAgenda[cellData.iso] = { iso: cellData.iso, busy: true, tasksWorked: {} };
        } else {
          if (previewAgenda[cellData.iso]) previewAgenda[cellData.iso].busy = false;
        }
      }
    });
    return previewAgenda;
  };

  const drawWorkSelection = (start, current) => {
    document.querySelectorAll('.agenda-cell').forEach(cell => {
      const inBox = start && current && isinBox(getDataFromCell(cell), start, current);
      cell.style.boxShadow = inBox ? 'inset 0 0 0 2px #1976d2' : '';
    });
  };

  table.addEventListener("mousedown", (event) => {
    if (event.target.tagName === "TD" && event.target.classList.contains("agenda-cell")) {
      startCellData = getDataFromCell(event.target);
      currentHoverData = startCellData;
      if (agendaMode === 'work') {
        drawWorkSelection(startCellData, currentHoverData);
      } else {
        showPreview();
      }
      isEditingAgenda = true;
    }
  });

  table.addEventListener("mouseover", (event) => {
    if (startCellData && event.target.tagName === "TD" && event.target.classList.contains("agenda-cell")) {
      currentHoverData = getDataFromCell(event.target);
      if (agendaMode === 'work') {
        drawWorkSelection(startCellData, currentHoverData);
      } else {
        showPreview();
      }
    }
  });

  if (window.agendaMouseUpHandler) document.removeEventListener("mouseup", window.agendaMouseUpHandler);

  window.agendaMouseUpHandler = () => {
    if (startCellData && currentHoverData) {
      if (agendaMode === 'work') {
        const isos = [];
        document.querySelectorAll('.agenda-cell').forEach(cell => {
          const cellData = getDataFromCell(cell);
          if (isinBox(cellData, startCellData, currentHoverData)) isos.push(cellData.iso);
        });
        startCellData = null; currentHoverData = null; isEditingAgenda = false;
        drawWorkSelection(null, null);
        openWorkEditModal(isos);
        return;
      }

      document.querySelectorAll('.agenda-cell').forEach(cell => {
        const cellData = getDataFromCell(cell);
        if (isinBox(cellData, startCellData, currentHoverData)) {
          let existingItem = state.agenda[cellData.iso];
          if (!startCellData.busy) {
            if (existingItem) existingItem.busy = true;
            else state.agenda[cellData.iso] = { iso: cellData.iso, busy: true, tasksWorked: {} };
          } else {
            if (existingItem) existingItem.busy = false;
          }
        }
      });
      startCellData = null; currentHoverData = null; isEditingAgenda = false;
      previewAgenda = null;
      Save(true); UpdateTimeScalesRender(); updateCurrentTimeLine();
    }
  };
  document.addEventListener("mouseup", window.agendaMouseUpHandler);
}

function checkTimeScaleDone() {
  if (auth.currentUser && !hasSyncedWithFirebase) return false;
  let SomethingChanged = false;
  let nowMs = new Date().getTime();
  let lostScales = [];
  let runningTaskAfterCheck = null;

  Object.values(state.timeScales).forEach((scale) => {
    let scaleStartMs = new Date(scale.start).getTime();
    let scaleEndMs = getCalendarDurationEnd(new Date(scaleStartMs), scale.duration);
    
    if (scaleEndMs <= nowMs) {
      SomethingChanged = true;
      let isFirstMissedCycle = true;
      let missedThisCheck = false;
      let streakBeforeMiss = getTimeScaleStreak(scale.id);
      const runningTask = Object.values(state.tasks).find(task => task.running);
      const getRunningTaskElapsed = (task, cycleStartMs, cycleEndMs, isFirstCycle) => {
        if (task.isHabit) {
          return isFirstCycle ? getProgressElapsed(task, scale.id) : 0;
        }

        if (task !== runningTask || !startTime) {
          return isFirstCycle ? Number(task.times[scale.id]?.elapsed) || 0 : 0;
        }

        if (!isFirstCycle) return 0;

        const sessionStartMs = Number(startTime);
        const sessionBaseline = Number(startCounters?.[scale.id]?.elapsed) || 0;
        const baselineBelongsToCycle = sessionStartMs < cycleEndMs;
        const sessionWorked = Math.max(
          0,
          Math.min(nowMs, cycleEndMs) - Math.max(sessionStartMs, cycleStartMs)
        ) / 1000;

        return (baselineBelongsToCycle ? sessionBaseline : 0) + sessionWorked;
      };
      const getRunningTaskRawElapsed = (task, cycleStartMs, cycleEndMs, isFirstCycle) => {
        if (task !== runningTask || !startTime) {
          return isFirstCycle ? Number(task.times[scale.id]?.elapsed) || 0 : 0;
        }
        if (!isFirstCycle) return 0;

        const sessionStartMs = Number(startTime);
        const sessionBaseline = Number(startCounters?.[scale.id]?.elapsed) || 0;
        const baselineBelongsToCycle = sessionStartMs < cycleEndMs;
        const sessionWorked = Math.max(
          0,
          Math.min(nowMs, cycleEndMs) - Math.max(sessionStartMs, cycleStartMs)
        ) / 1000;

        return (baselineBelongsToCycle ? sessionBaseline : 0) + sessionWorked;
      };
      let completedRunningTaskElapsed = 0;

      while (scaleEndMs <= nowMs) {
        const cycleEndMs = scaleEndMs;
        const totals = Object.values(state.tasks).reduce((acc, task) => {
          const elapsed = getRunningTaskElapsed(task, scaleStartMs, cycleEndMs, isFirstMissedCycle);
          acc.elapsed += elapsed;
          acc.goal += getProgressGoal(task, scale.id);
          return acc;
        }, { elapsed: 0, goal: 0 });

        if (runningTask && !runningTask.isHabit) {
          completedRunningTaskElapsed += getRunningTaskElapsed(runningTask, scaleStartMs, cycleEndMs, isFirstMissedCycle);
        }

        if (totals.goal > 0 && totals.elapsed < totals.goal) {
          missedThisCheck = true;
        }

        if (totals.elapsed > 0 || hasRecordedScaleWork(scale.id)) {
          const statId = crypto.randomUUID();
          state.statistics[statId] = {
            id: statId,
            scaleId: scale.id,
            name: scale.name,
            timeWorked: totals.elapsed,
            goal: totals.goal,
            duration: scale.duration,
            start: new Date(scaleStartMs).toISOString(),
            tasks: Object.entries(state.tasks).map(([taskId, task]) => {
              const elapsed = getRunningTaskElapsed(task, scaleStartMs, cycleEndMs, isFirstMissedCycle);
              const rawElapsed = getRunningTaskRawElapsed(task, scaleStartMs, cycleEndMs, isFirstMissedCycle);

              return {
                id: task.id || taskId,
                name: task.name,
                isHabit: task.isHabit,
                sessions: task.times[scale.id]?.sessions || 0,
                targetSessions: task.times[scale.id]?.targetSessions || 0,
                elapsed: Math.round(elapsed),
                rawElapsed: Math.round(rawElapsed),
                goal: Math.round(task.times[scale.id]?.goal || 0)
              };
            })
          };
        }

        scaleStartMs = cycleEndMs;
        scaleEndMs = getCalendarDurationEnd(new Date(scaleStartMs), scale.duration);
        isFirstMissedCycle = false;
      }

      const runningTaskCarryover = runningTask && !runningTask.isHabit
        ? (() => {
            const sessionBaseline = Number(startCounters?.[scale.id]?.elapsed) || 0;
            const currentElapsed = sessionBaseline + Math.max(0, nowMs - Number(startTime)) / 1000;
            return Math.max(0, currentElapsed - completedRunningTaskElapsed);
          })()
        : 0;

      if (missedThisCheck) lostScales.push({ id: scale.id, lostStreak: streakBeforeMiss });

      let finalDate = new Date(scaleStartMs);
      scale.start = finalDate.toISOString();
      
      Object.values(state.tasks).forEach((task) => {
        if (task.times && task.times[scale.id]) {
            const carryover = task === runningTask
              ? task.isHabit
                ? 0
                : runningTaskCarryover
              : 0;
            task.times[scale.id].elapsed = carryover;
            task.times[scale.id].sessions = 0;
        }
        if (task.running) runningTaskAfterCheck = task;
      });
    }
  });

  if (runningTaskAfterCheck) {
    startTime = new Date().getTime();
    runningTaskAfterCheck.startedAt = startTime;
    runningTaskAfterCheck.lastTimerUpdateAt = startTime;
    if (!auth.currentUser) {
      runningTaskAfterCheck.timerBaseline = JSON.parse(JSON.stringify(runningTaskAfterCheck.times));
    }
    startCounters = getTimerBaseline(runningTaskAfterCheck);
  }

  if (SomethingChanged) { 
    Save(true); 
    RenderTasks(); 
    RenderTimeScales(); 
    RenderAgenda(); 
  }
  
  lostScales.forEach((scaleData, index) => {
    setTimeout(() => streakLostAnimation(scaleData.id, scaleData.lostStreak), index * 5500);
  });

  return SomethingChanged;
}

function streakLostAnimation(scaleId, lostStreak) {
  const scale = state.timeScales[scaleId];
  if (!scale) return;

  const overlay = document.createElement('div');
  overlay.className = 'streak-overlay';
  overlay.style.backgroundColor = 'rgba(20, 20, 20, 0.95)'; 

  const content = document.createElement('div');
  content.className = 'streak-content';

  const title = document.createElement('h2');
  title.className = 'streak-scale-name';
  title.innerText = `${scale.name} missed`;
  title.style.color = '#ff6b6b';

  const ringContainer = document.createElement('div');
  ringContainer.className = 'streak-ring-container';

  ringContainer.innerHTML = `
    <svg class="progress-ring" width="300" height="300">
      <circle class="ring-bg" cx="150" cy="150" r="130" stroke-width="12" fill="transparent"/>
      <circle class="ring-fill" cx="150" cy="150" r="130" stroke-width="12" fill="transparent" style="stroke: #ff6b6b; stroke-dashoffset: 0; transition: stroke-dashoffset 1.5s ease-in-out;"/>
    </svg>
    <div class="streak-anim-badge" style="color: #ff6b6b; transition: all 0.5s ease;">
      <svg class="streak-anim-svg" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
      </svg>
      <span class="streak-anim-number" style="transition: opacity 0.3s;">${lostStreak}</span>
    </div>
  `;

  content.appendChild(title);
  content.appendChild(ringContainer);
  if (lostStreak > 0) {
    const text = document.createElement('div');
    text.className = 'streak-text';
    text.innerText = 'Streak Lost';
    text.style.color = '#ff6b6b';
    content.appendChild(text);
  }
  
  overlay.appendChild(content);
  document.body.appendChild(overlay);

  void overlay.offsetWidth; 
  overlay.classList.add('active');

  const ringFill = ringContainer.querySelector('.ring-fill');
  const badge = ringContainer.querySelector('.streak-anim-badge');
  const numberEl = ringContainer.querySelector('.streak-anim-number');

  setTimeout(() => {
    const circumference = 130 * 2 * Math.PI;
    ringFill.style.strokeDashoffset = circumference; 
  }, 300);

  setTimeout(() => {
    numberEl.innerText = '0';
    badge.style.transform = 'scale(0.85)';
    badge.style.opacity = '0.6';
  }, 1800); 

  setTimeout(() => {
    overlay.classList.remove('active');
    setTimeout(() => overlay.remove(), 400); 
  }, 5000);
}

function openTimeScaleStatistics(scaleId) {
  const scaleStats = Object.values(state.statistics)
    .filter(stat => isRealProgressStat(stat) && stat.scaleId === scaleId)
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  
  const currentScale = state.timeScales[scaleId];
  if (currentScale) {
    scaleStats.push({
      id: 'preview',
      scaleId: currentScale.id,
      name: currentScale.name + " (Ongoing)",
      duration: currentScale.duration,
      start: currentScale.start,
      isPreview: true,
      tasks: Object.values(state.tasks).map(task => {
        return { 
          id: task.id, 
          name: task.name, 
          isHabit: task.isHabit,
          sessions: task.times[scaleId]?.sessions || 0, 
          targetSessions: task.times[scaleId]?.targetSessions || 0,
          elapsed: Math.round(getProgressElapsed(task, scaleId)), 
          rawElapsed: Math.round(Number(task.times[scaleId]?.elapsed) || 0),
          goal: Math.round(task.times[scaleId]?.goal || 0) 
        };
      })
    });
  }

  const formatStatDuration = seconds => formatDuration(Math.max(0, Number(seconds) || 0) * 1000);
  const formatSessions = val => Number.isInteger(Number(val)) ? val : Number(val).toFixed(1);
  const escapeStatHtml = value => String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[character]));
  
  const getStatWork = stat => (stat.tasks || []).reduce((total, task) => total + (task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0), 0);
  
  const now = Date.now();
  const getWorkSince = days => scaleStats
    .filter(stat => new Date(stat.start).getTime() >= now - days * 24 * 60 * 60 * 1000)
    .reduce((total, stat) => total + getStatWork(stat), 0);
    
  const taskTotals = new Map();

  scaleStats.forEach(stat => {
    (stat.tasks || []).forEach(task => {
      const taskId = task.id || task.name;
      if (!taskTotals.has(taskId)) taskTotals.set(taskId, { id: taskId, name: task.name || 'Unnamed task', isHabit: task.isHabit, total: 0, cycles: 0, history: [] });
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
  const totalWorkHistory = scaleStats.map(stat => ({ start: stat.start, elapsed: getStatWork(stat), sessions: 0 }));

  let runningStreak = 0;
  scaleStats.forEach(stat => {
    let totals = (stat.tasks || []).reduce((acc, task) => {
      acc.elapsed += Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
      acc.goal += Number(task.goal) || 0;
      return acc;
    }, { elapsed: 0, goal: 0 });

    if (totals.goal === 0 || totals.elapsed >= totals.goal) {
      runningStreak++;
    } else {
      runningStreak = 0; 
    }
    stat.historicalStreak = runningStreak;
  });

  const highestStreak = scaleStats.reduce((highest, stat) => Math.max(highest, stat.historicalStreak || 0), 0);

  {
    const STATS_PER_ROW = 14;
    const scaleName = currentScale ? currentScale.name : scaleStats[0].name;
    document.getElementById("modal-title").innerText = `Statistics for ${scaleName}`;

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
    const currentScaleCompleted = currentScale && getTimeScaleCompletion(currentScale) >= 100 ? 1 : 0;
    const currentStreak = getTimeScaleStreak(scaleId) + currentScaleCompleted;

    document.getElementById("modal-body").innerHTML = `
      ${styleBlock}
      <div class="stats-summary">
        <button type="button" class="stats-summary-card clickable" id="total-work-stat" style="font: inherit;"><span class="stats-summary-label">All time</span><span class="stats-summary-value">${formatStatDuration(scaleStats.reduce((total, stat) => total + getStatWork(stat), 0))}</span></button>
        <div class="stats-summary-card"><span class="stats-summary-label">Last week</span><span class="stats-summary-value">${formatStatDuration(getWorkSince(7))}</span></div>
        <div class="stats-summary-card"><span class="stats-summary-label">Last month</span><span class="stats-summary-value">${formatStatDuration(getWorkSince(30))}</span></div>
        <div class="stats-summary-card"><span class="stats-summary-label">Last year</span><span class="stats-summary-value">${formatStatDuration(getWorkSince(365))}</span></div>
        <div class="stats-summary-card stats-streak-card" style="flex-direction: column;"><span class="stats-summary-label" style="margin: 0;">Best streak</span><div class="streak-badge active ${currentStreak === highestStreak ? 'highest' : ''}" style="transform: scale(0.52); transform-origin: center; margin: -12px 0; text-shadow: none;"><svg class="flame-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/></svg><span class="streak-number">${highestStreak}</span></div></div>
      </div>
      <div style="font-weight: 700; margin: 4px 0 8px;">Work by task</div>
      <div id="task-statistics-list" style="display: grid; gap: 7px; margin-bottom: 14px;">
        ${taskRows.length ? taskRows.map(task => `
          <button type="button" class="task-stat-row" data-task-id="${escapeStatHtml(task.id)}">
            <div style="display: flex; justify-content: space-between; gap: 8px;"><strong style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeStatHtml(task.name)}</strong><span>${formatStatDuration(task.total)} total</span></div>
            <div style="display: flex; justify-content: space-between; color: #666; font-size: 0.8em; margin-top: 3px;"><span>${task.cycles} cycle${task.cycles === 1 ? '' : 's'}</span><span>${formatStatDuration(task.total / task.cycles)} average / cycle</span></div>
            <div class="task-stat-bar"><div class="task-stat-bar-fill" style="width: ${taskRows[0].total ? (task.total / taskRows[0].total) * 100 : 0}%;"></div></div>
          </button>
        `).join('') : '<div style="color: #666; padding: 8px 0;">No task time recorded yet.</div>'}
      </div>
      <div id="task-statistics-detail" style="display: none; border-top: 1px solid #eee; padding-top: 10px;"></div>
      <div id="modal-statistics-container" style="max-height: 60vh; overflow-y: auto; display: grid; grid-template-columns: repeat(${STATS_PER_ROW}, 1fr); gap: 5px; padding: 5px; margin-top: 10px;">
        ${
          scaleStats.map((stat, index)=>{
            let totals = (stat.tasks || []).reduce((acc, task) => {
              acc.elapsed += Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
              acc.goal += Number(task.goal) || 0;
              return acc;
            }, { elapsed: 0, goal: 0 });
            
            let percentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
            let clampedPercentage = Math.min(100, Math.max(0, percentage));
            let hue = (clampedPercentage / 100) * 120;
            
            let borderStyle = stat.isPreview ? "dashed" : "solid";
            let borderColor = percentage >= 100 ? "hsl(120, 100%, 45%)" : "hsl(0, 100%, 45%)";

            let opacity = "1";
            if (stat.isPreview && currentScale && percentage < 100) {
              const scaleStartMs = new Date(currentScale.start).getTime();
              const scaleEndMs = getCalendarDurationEnd(currentScale.start, currentScale.duration);
              const scaleDurationMs = scaleEndMs - scaleStartMs;
              const nowMs = Date.now();
              const slotDurationMs = 15 * 60 * 1000;
              let totalExcludedTimeMs = 0;
              let passedExcludedTimeMs = 0;
              Object.values(state.agenda).forEach(block => {
                if (!block.iso || !block.busy) return;
                const blockStartMs = new Date(block.iso).getTime();
                if (blockStartMs >= scaleStartMs && blockStartMs < scaleEndMs) {
                  totalExcludedTimeMs += slotDurationMs;
                  passedExcludedTimeMs += Math.max(0, Math.min(slotDurationMs, nowMs - blockStartMs));
                }
              });
              const totalTimeMs = scaleDurationMs - totalExcludedTimeMs;
              const rawTimeUsedMs = nowMs - scaleStartMs;
              const timeUsedMs = rawTimeUsedMs - passedExcludedTimeMs;
              const timeRatio = totalTimeMs > 0 && !isNaN(timeUsedMs)
                ? Math.min(1, Math.max(0, timeUsedMs / totalTimeMs))
                : 0;
              opacity = timeRatio.toFixed(3);
            }

            const streakDisplay = stat.historicalStreak > 0 ? `
              <div style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none;">
                <div class="streak-badge active" style="transform: scale(0.65); transform-origin: center; margin: 0; text-shadow: none;">
                  <svg class="flame-icon" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                    <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
                  </svg>
                  <span class="streak-number" style="position: relative; top: -2px;">${stat.historicalStreak}</span>
                </div>
              </div>
            ` : '';

            return `
              <div 
              class="heatmap-square time-scale" 
              data-index="${index}"
              style="margin: 0; border-radius: 6px; border: 2px ${borderStyle}${borderColor}; background-color: hsl(${hue}, 100\%, 45\%); box-shadow: inset 0 0 0 1px rgba(0,0,0,0.15); aspect-ratio: 1; opacity:${opacity}; display: flex; align-items: center; justify-content: center; color: white;">
                ${streakDisplay}
              </div>
            `
          }).join("")
        }
        ${
          Array.from({ length: emptySlotsCount }).map(() => `
            <div class="heatmap-square" style="margin: 0; border-radius: 6px; background-color: #f0f0f0; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.05); aspect-ratio: 1;"></div>
          `).join("")
        }
      </div>
    `; 
    
    const squares = document.querySelectorAll(".heatmap-square.time-scale");

    const renderHistoryChart = (title, history, isHabit = false) => {
      const detail = document.getElementById('task-statistics-detail');
      if (!detail || !history.length) return;
      detail.style.display = 'block';

      const buildChartSvg = (chartTitle, dataKey, formatFn, fallbackMax, chartHistory = history, pointFilter = () => true) => {
        const visibleHistory = chartHistory.filter(pointFilter);
        const maxVal = Math.max(...visibleHistory.map(item => item[dataKey]), fallbackMax);
        const averageVal = visibleHistory.reduce((total, item) => total + item[dataKey], 0) / visibleHistory.length;
        const chartWidth = 360;
        const chartHeight = 82;
        const chartPadding = { top: 10, right: 12, bottom: 20, left: 34 };
        const chartInnerWidth = chartWidth - chartPadding.left - chartPadding.right;
        const chartInnerHeight = chartHeight - chartPadding.top - chartPadding.bottom;
        const chartPoints = chartHistory.map((item, index) => {
          const x = chartPadding.left + (chartHistory.length === 1 ? chartInnerWidth / 2 : index * chartInnerWidth / (chartHistory.length - 1));
          const y = chartPadding.top + chartInnerHeight - (item[dataKey] / maxVal) * chartInnerHeight;
          return { ...item, x, y, visible: pointFilter(item), date: new Date(item.start).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) };
        });
        
        const pointSegments = [];
        chartPoints.forEach(point => {
          if (!point.visible) {
            pointSegments.push([]);
          } else if (!pointSegments.length) {
            pointSegments.push([point]);
          } else {
            pointSegments[pointSegments.length - 1].push(point);
          }
        });
        const lines = pointSegments
          .filter(segment => segment.length > 1)
          .map(segment => `<polyline points="${segment.map(point => `${point.x},${point.y}`).join(' ')}" />`)
          .join('');
        const averageY = chartPadding.top + chartInnerHeight - (averageVal / maxVal) * chartInnerHeight;

        return `
          <div style="margin-bottom: 12px;">
            <strong>${escapeStatHtml(chartTitle)}</strong>
            <svg class="task-history-chart" viewBox="0 0 ${chartWidth} ${chartHeight}" role="img" aria-label="${escapeStatHtml(chartTitle)}">
              <line x1="${chartPadding.left}" y1="${chartPadding.top}" x2="${chartPadding.left}" y2="${chartPadding.top + chartInnerHeight}" stroke="#aaa" />
              <line x1="${chartPadding.left}" y1="${averageY}" x2="${chartWidth - chartPadding.right}" y2="${averageY}" stroke="#eee" stroke-dasharray="2 2" />
              <line x1="${chartPadding.left}" y1="${chartPadding.top + chartInnerHeight}" x2="${chartWidth - chartPadding.right}" y2="${chartPadding.top + chartInnerHeight}" stroke="#ddd" />
              <text x="${chartPadding.left - 4}" y="${chartPadding.top + 3}" text-anchor="end">${formatFn(maxVal)}</text>
              <text x="${chartPadding.left - 4}" y="${averageY + 3}" text-anchor="end">${formatFn(averageVal)}</text>
              <text x="${chartPadding.left - 4}" y="${chartPadding.top + chartInnerHeight + 3}" text-anchor="end">0</text>
              ${lines}
              ${chartPoints.filter(point => point.visible).map(point => `<circle cx="${point.x}" cy="${point.y}" r="3"><title>${point.date}:${formatFn(point[dataKey])}</title></circle>`).join('')}
              <text x="${chartPadding.left}" y="${chartHeight - 4}">${chartPoints[0].date}</text>
              <text x="${chartWidth - chartPadding.right}" y="${chartHeight - 4}" text-anchor="end">${chartPoints[chartPoints.length - 1].date}</text>
            </svg>
          </div>
        `;
      };

      let chartsHtml = buildChartSvg(`${title} (Time) by cycle`, 'elapsed', formatStatDuration, 1);
      
      const habitHistory = history.filter(item => item.isHabit);
      if (isHabit && habitHistory.length > 0) {
        chartsHtml += buildChartSvg(`${title} (Sessions) by cycle`, 'sessions', formatSessions, 1, history, item => item.isHabit);
      }
      
      detail.innerHTML = chartsHtml;
    };

    document.querySelectorAll('.task-stat-row').forEach(row => row.addEventListener('click', () => {
      const task = taskTotals.get(row.dataset.taskId);
      if (!task) return;
      document.querySelectorAll('.task-stat-row').forEach(item => item.classList.remove('selected'));
      document.getElementById('total-work-stat')?.classList.remove('selected');
      row.classList.add('selected');
      renderHistoryChart(task.name, task.history, task.isHabit);
    }));

    document.getElementById('total-work-stat')?.addEventListener('click', event => {
      document.querySelectorAll('.task-stat-row').forEach(item => item.classList.remove('selected'));
      event.currentTarget.classList.add('selected');
      renderHistoryChart('Total work', totalWorkHistory, false);
    });
    
    squares.forEach(square => {
      Tooltip.bind(square, (el) => {
        const index = el.getAttribute("data-index");
        if (!index){
          return `<div style="text-align: center; color: #666; padding: 20px 10px;">No data available<br>When this time scale is over, you will see your work here</div>`;
        }
        const stat = scaleStats[index];
        
        let totals = (stat.tasks || []).reduce((acc, task) => {
          acc.elapsed += Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
          acc.goal += Number(task.goal) || 0; return acc;
        }, { elapsed: 0, goal: 0 });
        
        let percentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
        let hue = (Math.min(100, Math.max(0, percentage)) / 100) * 120;
        
        const startStr = new Date(stat.start).toLocaleDateString('en-GB');
        const endStr = addCalendarDays(new Date(stat.start), stat.duration - 1).toLocaleDateString('en-GB');
        const dateRange = stat.duration === 1 ? startStr : `${startStr} - ${endStr}`;

        const tasksHtml = (stat.tasks || []).sort((a, b) => (b.rawElapsed / b.goal) - (a.rawElapsed / a.goal)).map(task => {
          const taskGoal = Number(task.goal) || 0;
          if (taskGoal <= 0) return "";
          
          const taskElapsed = task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0;
          const taskProgressElapsed = Number(task.elapsed) || 0; 
          const taskProgress = (taskProgressElapsed / taskGoal) * 100;
          const taskHue = (Math.min(100, taskProgress) / 100) * 120;
          
          let statsText = '';
          if (task.isHabit) {
            statsText = `${task.sessions || 0} / ${task.targetSessions || 0} (${formatDuration(taskElapsed * 1000)})`;
          } else {
            statsText = `${formatDuration(taskElapsed * 1000)} / ${formatDuration(taskGoal * 1000)}`;
          }
          
          return `
            <div class="tt-task-row">
              <span style="font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 140px;">${task.name}</span>
              <span style="color: #666;">
                ${statsText} 
                <strong style="color:#333; margin-left: 5px;">${taskProgress.toFixed(1)}%</strong>
              </span>
            </div>
            <div class="tt-progress-bar">
              <div class="tt-progress-fill" style="width: ${Math.min(100, taskProgress)}%; background-color: hsl(${taskHue}, 100%, 45%);"></div>
            </div>
          `;
        }).join("");

        return `
          <div style="font-weight: bold; font-size: 1.1em; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 6px;">
            ${dateRange} ${stat.name.endsWith("(Ongoing)") ? "(Ongoing)" : ""}
          </div>
          ${stat.tasks && stat.tasks.length > 0 ? `
          <div class="tt-task-row" style="font-weight: bold; margin-top: 10px;">
            <span>Total Completion</span>
            <span>${formatDuration(totals.elapsed * 1000)} /${formatDuration(totals.goal * 1000)} <span style="margin-left: 5px;">${percentage.toFixed(1)}%</span></span>
          </div>
          <div class="tt-progress-bar" style="margin-bottom: 15px; height: 10px;">
            <div class="tt-progress-fill" style="width: ${Math.min(100, percentage)}\%; background-color: hsl(${hue}, 100%, 45%);"></div>
          </div>
          <div style="font-weight: bold; margin-bottom: 6px;">Task Breakdown</div>` : '<div style="text-align: center; color: #666; padding: 10px 0;">No tasks recorded for this time scale.</div><div style="text-align: center; color: #666; padding: 10px 0;">By definition, you have done all of your tasks.</div>'}
          ${tasksHtml}
        `;
      });
    });
  }

  document.getElementById("modal-cancel").style.display = "none";
  document.getElementById("btn-submit").innerText = "Close";
  document.getElementById("btn-submit").onclick = function() { 
    Tooltip.hide();
    closeModal("modal"); 
  };
  
  openModal("modal");
}

function openHelp(){
  document.getElementById("modal-title").innerText = "How to use the tracker";
  document.getElementById("modal-body").innerHTML = `
    <div style="line-height: 1.6; max-height: 60vh; overflow-y: auto; padding-right: 10px;">
      <p>This app is designed to help you balance your goals by tracking your tasks against the actual time you have available.</p>
      
      <hr style="margin: 15px 0; border: 0; border-top: 1px solid #ccc;" />

      <h4 style="margin-bottom: 5px;">Setting Your Timeframes</h4>
      <p style="margin-top: 0; font-size: 0.95em;">
        Start by setting up throught which time scales (daily, weekly, etc.) you want to set goals for. You can always tweak the duration and start date later by clicking the gear icon. As you work, the app will automatically measure your progress against these periods.
      </p>

      <h4 style="margin-bottom: 5px;">Working on Tasks</h4>
      <p style="margin-top: 0; font-size: 0.95em;">
        Once your scales are set, create some tasks. Clicking the gear icon on any task lets you assign specific time goals for it across each of your active time scales.<br>When you're ready to focus, simply click a task to start its timer. To pause it, just click it again or select a different task to switch what you are working on.
      </p>

      <h4 style="margin-bottom: 5px;">Managing Your Schedule</h4>
      <p style="margin-top: 0; font-size: 0.95em;">
        The Agenda is your daily schedule broken into 15-minute chunks. By clicking and dragging across the grid, you can block out times when you are asleep or busy. The app subtracts these red blocks from your active Time Scales, giving you a better picture of your actual workable hours.
      </p>

      <h4 style="margin-bottom: 5px;">Audio information</h4>
      <p style="margin-top: 0; font-size: 0.95em;">
        Make sure your volume is up so the app can guide you. You'll hear a single chime when you cross a specific time goal, a double chime when an entire task is completely finished, and three chimes when a full Time Scale wraps up.<br>If your schedule gets tight and you need to start working within the next 5 minutes to meet your goals, a ringing alarm will inform you.
      </p>

      <h4 style="margin-bottom: 5px;">Resetting</h4>
      <p style="margin-top: 0; font-size: 0.95em;">
        You can reset all timers and start all timescales over again by clicking the "Reset" button on the top right.
      </p>
    </div>
  `;

  document.getElementById("btn-submit").innerText = "Let's go!";
  document.getElementById("btn-submit").onclick = function() {
    closeModal("modal");
  }
  openModal("modal");
}

function giveUp() {
  const totalGiveUps = getGiveUpEvents().length;
  const totalGiveUpsText = totalGiveUps === 1 ? '1 time' : `${totalGiveUps} times`;

  document.getElementById("modal-title").innerText = "Give up?";
  document.getElementById("modal-body").innerHTML = `
  <div>
    ${totalGiveUps === 0 ? '' : `<p style="margin-top: 0; font-size: 0.95em; color: #d9534f;">
      Warning: You have already given up ${totalGiveUpsText}.
    </p>`}
    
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
  </div>`;
  document.getElementById("btn-submit").style.display = "none";
  document.getElementById("btn-give-up-bell").onclick = async function() {
    const confirmationInput = document.getElementById("give-up-confirmation");
    if (confirmationInput.value.trim().toLowerCase() === "i give up") {
      const statId = crypto.randomUUID();
      state.statistics[statId] = {
        id: statId,
        scaleId: null,
        name: "User Gave Up",
        timeWorked: 0,
        goal: 0,
        duration: 0,
        start: new Date().toISOString(),
        tasks: []
      };
      let runningTask = Object.values(state.tasks).find(t => t.running);
      if (runningTask) {
        toggleTask(runningTask.id, null); 
      }
      ring();
      Save(true);
      showGiveUpReminder();
      closeModal("modal");
    } else {
      confirmationInput.style.animation = "shake 0.3s";
      setTimeout(() => {
        confirmationInput.style.animation = "";
      }, 300);
    }
  }
  openModal("modal");
}

const openModal = (id) => document.getElementById(id).classList.add('active');
const closeModal = (id) => {
  document.getElementById("delete-button")?.remove();
  document.getElementById("move-up-button")?.remove();
  const submitButton = document.getElementById("btn-submit");
  const cancelButton = document.getElementById("modal-cancel");

  if (submitButton) {
    submitButton.style.display = "";
    submitButton.disabled = false;
    submitButton.innerText = "";
    submitButton.onclick = null;
  }

  if (cancelButton) cancelButton.style.display = "";
  const closeButton = document.querySelector(".close-btn");
  if (closeButton) closeButton.style.display = "";
  document.getElementById(id).classList.remove('active', 'time-alert');
};

document.getElementById("modal").addEventListener("click", event => {
  if (event.target === event.currentTarget) closeModal("modal");
});

function showLoading() { document.getElementById("loading-overlay").classList.remove("hidden"); }
function hideLoading() { document.getElementById("loading-overlay").classList.add("hidden"); }

window.resetTimes = resetTimes;
window.openHelp = openHelp;
window.closeModal = closeModal;
window.createNewTask = createNewTask;
window.toggleTask = toggleTask;
window.moveTaskUp = moveTaskUp;
window.editTask = editTask;
window.deleteTask = deleteTask;
window.createNewSubtask = createNewSubtask;
window.toggleSubtask = toggleSubtask;
window.addTimeScale = addTimeScale;
window.editTimeScale = editTimeScale;
window.deleteTimeScale = deleteTimeScale;
window.openModal = openModal;
window.openTimeScaleStatistics = openTimeScaleStatistics; 
window.giveUp = giveUp;
window.toggleDetails = toggleDetails;
window.openEditSubtaskModal = openEditSubtaskModal;
window.markStudied = markStudied;
window.openFocusedTask = openFocusedTask;
window.closeFocusedTask = closeFocusedTask;

window.addEventListener("resize", syncGlass);

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !focusedTaskId) return;
  if (document.querySelector(".modal-overlay.active")) return;
  closeFocusedTask();
});