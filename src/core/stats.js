// Pure statistics helpers (ported from the v1 monolith).

export function isRealProgressStat(stat) {
  return !!stat && typeof stat === "object" && stat.name !== "User Gave Up";
}

export function getStatTotalWork(stat) {
  if (!stat || typeof stat !== "object") return 0;
  const taskWork = (stat.tasks || []).reduce((sum, task) => {
    const val = task.rawElapsed !== undefined ? Number(task.rawElapsed) : Number(task.elapsed) || 0;
    return sum + Math.max(0, val);
  }, 0);
  return Math.max(taskWork, Number(stat.timeWorked) || 0);
}

export function hasRecordedScaleWork(scaleId, statistics) {
  return Object.values(statistics || {}).some(
    (stat) => isRealProgressStat(stat) && stat.scaleId === scaleId && getStatTotalWork(stat) > 0,
  );
}

/**
 * Remove zero-work stats that precede the first stat with work for each scale.
 * Mutates the passed statistics map; returns true when anything was removed.
 */
export function pruneLeadingZeroStats(statistics) {
  const entries = Object.entries(statistics || {});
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
      if (getStatTotalWork(statistics[statId]) === 0) {
        delete statistics[statId];
        removedAny = true;
      }
    }
  });

  return removedAny;
}

export function formatGiveUpCountdown(ms) {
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

  return parts.join(" ");
}

export function formatAlertMinutes(totalMinutes) {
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

export function getGiveUpEvents(statistics) {
  return Object.values(statistics || {})
    .filter((stat) => stat && typeof stat === "object" && stat.name === "User Gave Up" && stat.start)
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime());
}

export function getTimeScaleStreak(scaleId, statistics) {
  const scaleStats = Object.values(statistics || {})
    .filter((stat) => isRealProgressStat(stat) && stat.scaleId === scaleId)
    .sort((a, b) => new Date(b.start) - new Date(a.start));

  let streakInScales = 0;
  for (const stat of scaleStats) {
    const cappedTotalWorked = (stat.tasks || []).reduce((sum, task) => {
      return sum + Math.min(Number(task.elapsed) || 0, Number(task.goal) || 0);
    }, 0);
    if (stat.goal === 0 || cappedTotalWorked >= stat.goal) {
      streakInScales++;
    } else {
      break;
    }
  }
  return streakInScales;
}
