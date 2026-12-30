// App context: the shared mutable UI/timer state every ui/* module and
// timer.js read through. Keeping it in one tiny module avoids circular
// imports between the view modules.

export const app = {
  store: null,
  auth: null,
  friends: null,
  // timer session (owned by src/timer.js)
  startTime: undefined,
  startCounters: null,
  lastTime: undefined,
  deltaTime: 0,
  hasCompletedInitialLoad: false,
  hasEvaluatedInitialTimeAlert: false,
  hasRungToday: false,
  hasPrunedLeadingZeroStats: false,
  // focused view
  focusedTaskId: null,
  focusedTaskClosing: false,
  focusedViewAnimating: false,
  focusedViewAnimationVersion: 0,
  // agenda view
  agendaOffsetDays: 0,
  agendaMode: "busy",
  agendaWeekStart: 1,
  isEditingAgenda: false,
  isTimeScaleDetailsVisible: false,
  previewAgenda: null,
  currentRequiredSlots: new Map(),
  // populated by main.js after boot
  render: {
    tasks: () => {},
    timeScales: () => {},
    agenda: () => {},
    updateTasks: () => {},
    updateTimeScales: () => {},
    updateAgenda: () => {},
    focused: () => {},
    updateFocusBar: () => {},
  },
  actions: {},
};

export function state() {
  return app.store ? app.store.getState() : { tasks: {}, timeScales: {}, statistics: {}, agendaDays: null };
}

export function tasksMap() {
  return app.store?.getState()?.tasks || {};
}

export function scalesMap() {
  return app.store?.getState()?.timeScales || {};
}

export function statisticsMap() {
  return app.store?.getState()?.statistics || {};
}

export function sortedScales() {
  return Object.values(scalesMap()).sort((a, b) => Number(a.duration) - Number(b.duration));
}

export function sortedTasks() {
  return Object.values(tasksMap()).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}
