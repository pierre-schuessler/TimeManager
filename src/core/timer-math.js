// Pure timer baseline math (ported from the v1 monolith).
// v2 difference: getTimerBaseline no longer branches on the auth user —
// a stored `timerBaseline` always wins, otherwise we reconstruct the
// baseline by subtracting the already-recorded running session.

export function getTimerBaseline(task) {
  if (!task) return {};
  const baseline = JSON.parse(JSON.stringify(task.timerBaseline || task.times || {}));
  if (task.timerBaseline) return baseline;

  const sessionStartMs = Number(task.startedAt);
  const lastRecordedAt = Number(task.lastTimerUpdateAt);
  if (
    !task.running ||
    !Number.isFinite(sessionStartMs) ||
    !Number.isFinite(lastRecordedAt) ||
    lastRecordedAt < sessionStartMs
  ) {
    return baseline;
  }

  const sessionElapsed = (lastRecordedAt - sessionStartMs) / 1000;
  Object.values(baseline).forEach((time) => {
    time.elapsed = Math.max(0, (Number(time.elapsed) || 0) - sessionElapsed);
  });
  return baseline;
}

export function getAgendaRecordedAt(task, sessionStart) {
  const agendaRecordedAt = Number(task?.agendaRecordedAt);
  if (Number.isFinite(agendaRecordedAt)) return agendaRecordedAt;

  const lastTimerUpdateAt = Number(task?.lastTimerUpdateAt);
  return Number.isFinite(lastTimerUpdateAt) && lastTimerUpdateAt >= sessionStart
    ? lastTimerUpdateAt
    : sessionStart;
}
