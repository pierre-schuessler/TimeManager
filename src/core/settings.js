// Pure settings helpers. Settings are a synced store section (local
// signed-out, Firebase signed-in), kept separate from the theme preference:
// the section holds small app-level flags such as which announcement modals
// the user has already seen, so one-time promos show exactly once per user
// (and, after a merge migration, once per account).

export const DEFAULT_SETTINGS = { seenPromos: {} };

export function normalizeSeenPromos(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const seen = {};
  for (const [key, flag] of Object.entries(value)) {
    if (key && flag === true) seen[key] = true;
  }
  return seen;
}

export function normalizeSettings(value) {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return { seenPromos: normalizeSeenPromos(raw.seenPromos) };
}

export function hasSeenPromo(settings, promoId) {
  return normalizeSettings(settings).seenPromos[promoId] === true;
}

export function markPromoSeen(settings, promoId) {
  const normalized = normalizeSettings(settings);
  if (promoId) normalized.seenPromos[promoId] = true;
  return normalized;
}
