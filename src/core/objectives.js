// Pure objective helpers. Objectives are a synced store section (see
// io/store.js): local signed-out, Firebase signed-in. An objective without
// work attached is allowed here — the UI shows it in warning state.
//
// Nesting: an objective may also link *other objectives* ("to reach this one, I
// need these others too"). `links` holds task/subtask links; `subObjectives`
// holds ids of child objectives, kept acyclic (a cycle would mean an objective
// needs itself, directly or through a chain, to be reached).

export const OBJECTIVE_VARIANTS = [
  {
    id: "modal",
    name: "Objectives modal",
    placement: "Modal opened from the top bar",
    addFlow: "Add/edit inside the modal, with task, subtask and nested-objective pickers",
    description: "All objectives live in one modal: a nested list you can expand to see what each objective is made of.",
  },
];
export const DEFAULT_OBJECTIVE_VARIANT = "modal";

// Edit-objective modal layouts. The clutter complaint: title + notes + a wide
// two-column task picker + a whole nested-objective section (list, chips, and
// a full picker per inline draft) all compete at once. These four rearrange
// the *same* blocks; the chosen one is picked in Settings → Objectives.
export const OBJECTIVE_EDIT_LAYOUTS = [
  { id: "stacked", name: "1. Stacked (current)", description: "Everything in one scroll: title, notes, task picker, nested objectives. Nothing hidden, nothing to open." },
  { id: "stepper", name: "2. Stepper", description: "One step at a time — Objective, then Work, then Nested — with Back/Next. Only one picker is ever on screen." },
  { id: "tabs", name: "3. Tabs", description: "Objective / Work / Nested tabs at the top. Jump anywhere, always see which section you're in." },
  { id: "accordion", name: "4. Accordion", description: "Collapsed sections you open one at a time. Each header summarizes what's inside (e.g. '2 tasks', '3 nested')." },
  { id: "minimal", name: "5. Minimal", description: "Just the title. Work and nested objectives stay folded behind '+ Add work' / '+ Add nested', shown as chips once linked." },
];
export const DEFAULT_OBJECTIVE_EDIT_LAYOUT = "stacked";

export function normalizeObjectiveEditLayout(value) {
  return OBJECTIVE_EDIT_LAYOUTS.some((l) => l.id === value) ? value : DEFAULT_OBJECTIVE_EDIT_LAYOUT;
}

export function getObjectiveEditLayoutMeta(id) {
  const key = normalizeObjectiveEditLayout(id);
  return OBJECTIVE_EDIT_LAYOUTS.find((l) => l.id === key) || OBJECTIVE_EDIT_LAYOUTS[0];
}
// Legacy ids from the earlier multi-interface experiments resolve to the modal.
const LEGACY_VARIANT_MAP = {
  "multi-pick": "modal",
  "chip-builder": "modal",
  tree: "modal",
  "search-add": "modal",
  cascade: "modal",
  "dash-panel": "modal",
  "inline-form": "modal",
  "header-strip": "modal",
  "settings-list": "modal",
  "modal-manager": "modal",
  "grouped-panel": "modal",
  "progress-wall": "modal",
  "quick-add-bar": "modal",
  "floating-widget": "modal",
  "bottom-ticker": "modal",
};

export function normalizeObjectiveVariant(value) {
  if (OBJECTIVE_VARIANTS.some((v) => v.id === value)) return value;
  if (typeof value === "string" && LEGACY_VARIANT_MAP[value]) return LEGACY_VARIANT_MAP[value];
  return DEFAULT_OBJECTIVE_VARIANT;
}

export function getObjectiveVariantMeta(id) {
  const key = normalizeObjectiveVariant(id);
  return OBJECTIVE_VARIANTS.find((v) => v.id === key) || OBJECTIVE_VARIANTS[0];
}

function cleanId(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

/** Normalize one raw objective, or return null if it has no title or no valid links. */
export function normalizeObjective(raw, fallbackId = null) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = cleanId(raw.id) || cleanId(fallbackId);
  if (!id) return null;
  const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : null;
  if (!title) return null;
  const links = [];
  const seen = new Set();
  const rawLinks = Array.isArray(raw.links) ? raw.links : [];
  for (const link of rawLinks) {
    if (!link || typeof link !== "object") continue;
    const taskId = cleanId(link.taskId);
    if (!taskId) continue;
    const subtaskId = cleanId(link.subtaskId);
    const key = `${taskId}:${subtaskId || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push(subtaskId ? { taskId, subtaskId } : { taskId });
  }
  // Nested objectives: ids of child objectives that help reach this one.
  // Self-links are dropped here; cross-objective cycles are rejected as a set
  // by normalizeObjectives (it knows the whole graph).
  const subObjectives = [];
  const seenSub = new Set();
  const rawSubs = Array.isArray(raw.subObjectives) ? raw.subObjectives : [];
  for (const value of rawSubs) {
    const subId = cleanId(value);
    if (!subId || subId === id || seenSub.has(subId)) continue;
    seenSub.add(subId);
    subObjectives.push(subId);
  }
  // Objectives may exist with no linked work yet (the UI shows a warning
  // state for those). Only the id/title/shape rules above reject an entry.
  const objective = {
    id,
    title,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    links,
    subObjectives,
  };
  if (typeof raw.createdAt === "string" && raw.createdAt) objective.createdAt = raw.createdAt;
  if (typeof raw.updatedAt === "string" && raw.updatedAt) objective.updatedAt = raw.updatedAt;
  return objective;
}

export function normalizeObjectives(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const normalized = normalizeObjective(value, key);
    if (normalized) out[normalized.id] = normalized;
  }
  // Nesting integrity, as a set: drop sub-objective ids that point nowhere
  // and break cycles (keep the first edge that closes one out). Objectives
  // are kept even with no work beneath them — the UI flags those as warning
  // state rather than deleting them.
  for (const objective of Object.values(out)) {
    objective.subObjectives = (objective.subObjectives || []).filter((subId) => Boolean(out[subId]));
  }
  breakObjectiveCycles(out);
  return out;
}

/** True when this objective (or anything nested beneath it) links a task/subtask. */
export function hasWorkBeneath(objective, objectivesById, seen = new Set()) {
  if (!objective || seen.has(objective.id)) return false;
  seen.add(objective.id);
  if ((objective.links || []).length) return true;
  return (objective.subObjectives || []).some((subId) => hasWorkBeneath(objectivesById?.[subId], objectivesById, seen));
}

/**
 * Remove sub-objective edges that would create a cycle. Edges are accepted in
 * document order; an edge parent→child is dropped when child can already reach
 * parent through accepted edges. Mutates the given map's subObjectives arrays.
 */
export function breakObjectiveCycles(objectivesById) {
  const accepted = new Map(Object.keys(objectivesById).map((id) => [id, []]));
  const reaches = (from, target, seen = new Set()) => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (accepted.get(from) || []).some((next) => reaches(next, target, seen));
  };
  for (const objective of Object.values(objectivesById)) {
    const kept = [];
    for (const subId of objective.subObjectives || []) {
      if (subId === objective.id || reaches(subId, objective.id)) continue;
      kept.push(subId);
      accepted.get(objective.id).push(subId);
    }
    objective.subObjectives = kept;
  }
  return objectivesById;
}

/** Ids that can appear under `objectiveId` without creating a cycle (excludes itself and its descendants... actually its ancestors). */
export function nestableObjectiveIds(objectivesById, objectiveId) {
  // An objective cannot nest under itself, nor under anything that (transitively)
  // nests under it — that would close a cycle. So exclude: itself + every
  // objective that lists it as a sub-objective, transitively upward.
  const excluded = new Set([objectiveId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const objective of Object.values(objectivesById || {})) {
      if (excluded.has(objective.id)) continue;
      if ((objective.subObjectives || []).some((subId) => excluded.has(subId))) {
        excluded.add(objective.id);
        grew = true;
      }
    }
  }
  return Object.keys(objectivesById || {}).filter((id) => !excluded.has(id));
}

/** Flatten one objective with its nested children (depth-first, cycle/path safe). */
export function flattenObjectiveTree(objective, objectivesById, { depth = 0, seen = new Set() } = {}) {
  const rows = [{ objective, depth }];
  if (seen.has(objective.id)) return rows;
  seen.add(objective.id);
  for (const subId of objective.subObjectives || []) {
    const child = objectivesById?.[subId];
    if (!child) continue;
    rows.push(...flattenObjectiveTree(child, objectivesById, { depth: depth + 1, seen }));
  }
  return rows;
}

/** Top-level objectives: those not nested under any other objective. */
export function rootObjectives(objectivesById) {
  const nested = new Set();
  for (const objective of Object.values(objectivesById || {})) {
    for (const subId of objective.subObjectives || []) nested.add(subId);
  }
  return Object.values(objectivesById || {}).filter((o) => !nested.has(o.id));
}

export function linkKey(link) {
  return `${link.taskId}:${link.subtaskId || ""}`;
}

export function sameLink(a, b) {
  return a.taskId === b.taskId && (a.subtaskId || null) === (b.subtaskId || null);
}

/** True when a whole-task link for taskId exists (subtask links are then redundant). */
export function hasWholeTaskLink(links, taskId) {
  return (links || []).some((l) => l.taskId === taskId && !l.subtaskId);
}

/**
 * Add a link. Task links and subtask links are independent entries: adding a
 * whole-task link keeps any subtask links for that task, and adding a
 * subtask link keeps the whole-task link — both show as separate chips, and
 * each is removed separately. The only dedupe is the exact same link.
 * Returns a new array.
 */
export function addLink(links, link) {
  const current = links || [];
  if (current.some((l) => sameLink(l, link))) return current;
  return link.subtaskId
    ? [...current, { taskId: link.taskId, subtaskId: link.subtaskId }]
    : [...current, { taskId: link.taskId }];
}

export function removeLink(links, link) {
  return (links || []).filter((l) => !sameLink(l, link));
}

/** Human label for a link against the current task map, e.g. "Reading › Chapter 10". */
export function linkLabel(link, tasks) {
  const task = tasks?.[link.taskId];
  const taskName = task?.name?.trim() ? task.name : "Deleted task";
  if (!link.subtaskId) return taskName;
  const sub = task?.subtasks?.[link.subtaskId];
  return `${taskName} › ${sub?.name?.trim() ? sub.name : "Deleted subtask"}`;
}

/** Drop links whose task (or subtask) no longer exists. */
export function pruneLinks(links, tasks) {
  return (links || []).filter((link) => {
    const task = tasks?.[link.taskId];
    if (!task) return false;
    return !link.subtaskId || Boolean(task.subtasks?.[link.subtaskId]);
  });
}
