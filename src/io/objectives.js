// Objectives persistence — now a synced store section (see io/store.js):
// localStorage `time-manager:v2:objectives` signed-out, Firebase
// `users/{uid}/objectives` signed-in. The direct localStorage helpers below
// survive only to adopt data saved under the pre-section key
// (`time-manager:objectives`) on first load of the new section. Variant
// choice stays a device-local preference here.

import {
  normalizeObjectives,
  normalizeObjectiveVariant,
  normalizeObjectiveEditLayout,
  pruneLinks,
} from "../core/objectives.js";

export const OBJECTIVES_STORAGE_KEY = "time-manager:objectives";
export const OBJECTIVE_VARIANT_STORAGE_KEY = "time-manager:settings:objective-variant";
export const OBJECTIVE_EDIT_LAYOUT_STORAGE_KEY = "time-manager:settings:objective-edit-layout";

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function readObjectives(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(OBJECTIVES_STORAGE_KEY);
    if (!raw) return {};
    return normalizeObjectives(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** Objectives saved under the legacy pre-section key (first-load adoption). */
export function readLegacyObjectives(storage = defaultStorage()) {
  return readObjectives(storage);
}

export function clearLegacyObjectives(storage = defaultStorage()) {
  try {
    storage?.removeItem(OBJECTIVES_STORAGE_KEY);
  } catch {}
}

export function writeObjectives(objectives, storage = defaultStorage()) {
  const normalized = normalizeObjectives(objectives);
  try {
    storage?.setItem(OBJECTIVES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Private mode / full storage: objectives still work for this session.
  }
  return normalized;
}

export function saveObjective(objective, storage = defaultStorage()) {
  // Validate against the full stored set so nested edges are normalized as a
  // whole (dangling ids dropped, cycles broken). Work-less objectives are
  // saved too — the UI flags them with a warning instead of discarding them.
  const all = readObjectives(storage);
  const candidate = { ...all, [objective.id]: objective };
  const normalizedAll = normalizeObjectives(candidate);
  const normalized = normalizedAll[objective.id];
  if (!normalized) return null;
  writeObjectives(normalizedAll, storage);
  return normalized;
}

export function deleteObjective(id, storage = defaultStorage()) {
  const all = readObjectives(storage);
  delete all[id];
  // Detach from any parents; parents left with no work beneath them are
  // dropped by normalization, exactly like objectives whose tasks vanished.
  for (const objective of Object.values(all)) {
    objective.subObjectives = (objective.subObjectives || []).filter((subId) => subId !== id);
  }
  writeObjectives(all, storage);
}

/**
 * Remove links pointing at deleted tasks/subtasks. Nesting and the
 * objectives themselves are preserved even when all their work vanishes —
 * they just enter warning state in the UI.
 * Note: the synced UI now prunes through the store (see ui/objectives.js
 * `currentObjectives`); this helper remains for the legacy-key adoption path.
 */
export function pruneObjectivesToTasks(objectives, tasks, storage = defaultStorage()) {
  const pruned = {};
  let changed = false;
  for (const objective of Object.values(objectives || {})) {
    const links = pruneLinks(objective.links, tasks);
    pruned[objective.id] = links.length === (objective.links || []).length
      ? objective
      : { ...objective, links };
    if (pruned[objective.id] !== objective) changed = true;
  }
  // Set-level normalization drops dangling nested edges (nothing else).
  const normalized = normalizeObjectives(pruned);
  if (!changed && Object.keys(normalized).length === Object.keys(pruned).length) {
    // Nothing to clean up: return without touching storage, so merely
    // rendering objectives on a fresh boot writes nothing.
    return normalized;
  }
  return writeObjectives(normalized, storage);
}

export function readObjectiveVariant(storage = defaultStorage()) {
  try {
    return normalizeObjectiveVariant(storage?.getItem(OBJECTIVE_VARIANT_STORAGE_KEY));
  } catch {
    return normalizeObjectiveVariant(null);
  }
}

export function saveObjectiveVariant(value, storage = defaultStorage()) {
  const variant = normalizeObjectiveVariant(value);
  try {
    storage?.setItem(OBJECTIVE_VARIANT_STORAGE_KEY, variant);
  } catch {
    // Session-only choice when storage is unavailable.
  }
  return variant;
}

export function readObjectiveEditLayout(storage = defaultStorage()) {
  try {
    return normalizeObjectiveEditLayout(storage?.getItem(OBJECTIVE_EDIT_LAYOUT_STORAGE_KEY));
  } catch {
    return normalizeObjectiveEditLayout(null);
  }
}

export function saveObjectiveEditLayout(value, storage = defaultStorage()) {
  const layout = normalizeObjectiveEditLayout(value);
  try {
    storage?.setItem(OBJECTIVE_EDIT_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // Session-only choice when storage is unavailable.
  }
  return layout;
}
