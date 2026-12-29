// One-time announcement modals ("what's new" promos). Each promo has a
// stable id; once shown, its id is recorded in the synced settings section
// (`settings.seenPromos`) so it never appears again — offline or online,
// and across devices after sign-in migration.

import { app } from "./context.js";
import { hasSeenPromo, markPromoSeen } from "../core/settings.js";
import { showModal, closeModal } from "./modal.js";
import { openObjectivesManager } from "./objectives.js";

export const OBJECTIVES_PROMO_ID = "objectives-2026";

function isModalOpen() {
  return Boolean(document.getElementById("modal")?.classList.contains("active"));
}

/**
 * Show the objectives announcement once, if the user has not seen it yet.
 * Marks it seen as soon as it is shown, so refreshing or closing by any
 * path (button, backdrop, Esc) never brings it back. Returns true when
 * the promo was shown.
 */
export async function maybeShowObjectivesPromo() {
  const store = app.store;
  if (!store?.ensureSection || !store?.saveSettings) return false;
  try {
    await store.ensureSection("settings");
  } catch {
    // Fall through and read whatever is cached.
  }
  const settings = store.getState?.()?.settings || store.getSection?.("settings") || {};
  if (hasSeenPromo(settings, OBJECTIVES_PROMO_ID)) return false;
  if (isModalOpen()) return false;

  // Mark seen up front (fire-and-forget with logging): the flag must stick
  // even if the user refreshes with the promo still open.
  store
    .saveSettings(markPromoSeen(settings, OBJECTIVES_PROMO_ID))
    .catch((error) => console.error("failed to persist seen promo:", error));

  showModal({
    title: "New: Objectives",
    bodyHtml: `
      <div class="promo-body promo-split">
        <div class="promo-text">
          <p>With 2027 starting, capture your main objectives for the new year.</p>
          <p>Having a clear goal will help you move in the right direction. Make sure you choose actionable steps towards your goals to keep moving.</p>
        </div>
        <div class="promo-col" aria-hidden="true">
<svg class="promo-svg p1-svg" viewBox="0 0 300 190" role="img" aria-label="Animation: a hiker zig-zags up a switchback trail on a mountain towards a summit flag" focusable="false">
  <defs>
    <linearGradient id="p1-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#a8a3d8"/><stop offset=".45" stop-color="#cfc8ec"/><stop offset=".75" stop-color="#f6e3d3"/><stop offset="1" stop-color="#f9e8d8"/>
    </linearGradient>
    <linearGradient id="p1-mtn" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7d86b8"/><stop offset=".55" stop-color="#666fa3"/><stop offset="1" stop-color="#545f8f"/>
    </linearGradient>
    <linearGradient id="p1-mtn2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#9aa3cc"/><stop offset="1" stop-color="#7d88bc"/>
    </linearGradient>
    <g id="p1-pine"><path d="M0 -17 L5 -7.5 L2.4 -7.5 L6 1 L2 1 L6 8.5 L-6 8.5 L-2 1 L-5.5 1 L-2.4 -7.5 L-5 -7.5 Z" fill="#5f8a72"/><rect x="-1.4" y="8.5" width="2.8" height="4" fill="#8a6a58"/></g>
    <g id="p1-star"><path d="M0 -5 L1.3 -1.3 L5 0 L1.3 1.3 L0 5 L-1.3 1.3 L-5 0 L-1.3 -1.3 Z"/></g>
    <clipPath id="p1-clip"><rect x="2" y="2" width="296" height="186" rx="18"/></clipPath>
  </defs>
  <g clip-path="url(#p1-clip)">
    <rect x="2" y="2" width="296" height="186" fill="url(#p1-sky)"/>
    <g class="sun">
      <circle cx="52" cy="34" r="34" fill="#ffb59e" opacity="0.1"/><circle cx="52" cy="34" r="26" fill="#ffb59e" opacity="0.2"/>
      <g class="rays" stroke="#ffa48a" stroke-width="2.4" stroke-linecap="round" opacity=".55">
        <line x1="52" y1="4" x2="52" y2="12"/><line x1="52" y1="56" x2="52" y2="64"/><line x1="22" y1="34" x2="30" y2="34"/><line x1="74" y1="34" x2="82" y2="34"/>
        <line x1="31" y1="13" x2="37" y2="19"/><line x1="67" y1="49" x2="73" y2="55"/><line x1="73" y1="13" x2="67" y2="19"/><line x1="37" y1="49" x2="31" y2="55"/>
      </g>
      <circle cx="52" cy="34" r="19" fill="#ffb59e"/><circle cx="52" cy="34" r="13.5" fill="#ffc9b0"/>
    </g>
    <path d="M2 188 L2 96 L44 64 L78 96 L112 70 L150 104 L186 82 L298 150 L298 188 Z" fill="#b9bde0" opacity=".7"/>
    <path d="M44 64 L54 78 L48 80 L44 74 L40 81 L33 77 Z" fill="#fffdf8" opacity=".9"/>
    <g class="cloud1" fill="#fffdf8" opacity=".92"><ellipse cx="0" cy="24" rx="24" ry="7"/><ellipse cx="15" cy="20" rx="16" ry="9"/><ellipse cx="-17" cy="21" rx="18" ry="6"/></g>
    <g class="cloud2" fill="#fffdf8" opacity=".65"><ellipse cx="0" cy="58" rx="18" ry="5.5"/><ellipse cx="12" cy="55" rx="12" ry="6"/></g>
    <g class="birds"><path class="bird" d="M0 0 Q5 -5 10 0 Q15 -5 20 0"/><path class="bird" d="M26 10 Q30 6 34 10 Q38 6 42 10" style="animation-delay:.25s"/></g>
    <path d="M2 188 L2 128 L70 92 L140 66 L232 38 L298 96 L298 188 Z" fill="url(#p1-mtn)"/>
    <path d="M2 128 L70 92 L140 66 L232 38 L214 188 L2 188 Z" fill="url(#p1-mtn2)" opacity=".55"/>
    <path d="M232 38 L298 96 L298 188 L214 188 Z" fill="#3f4a7d" opacity=".45"/>
    <path d="M232 38 L252 60 L242 62 L234 52 L227 63 L216 57 Z" fill="#fffdf8"/>
    <path d="M232 38 L243 54 L238 61 L232 52 L227 62 L222 50 Z" fill="#e3def5"/>
    <g fill="#fffdf8" opacity=".10"><ellipse cx="90" cy="120" rx="44" ry="12" transform="rotate(-14 90 120)"/><ellipse cx="170" cy="100" rx="38" ry="10" transform="rotate(-16 170 100)"/><ellipse cx="60" cy="150" rx="40" ry="11" transform="rotate(-12 60 150)"/></g>
    <g stroke="#fffdf8" stroke-width="2" opacity=".10" stroke-linecap="round">
      <path d="M40 120 C 90 104, 150 88, 205 70" fill="none"/><path d="M60 146 C 110 130, 170 112, 220 92" fill="none"/><path d="M30 102 C 80 88, 140 74, 196 58" fill="none"/>
    </g>
    <g stroke="#3f4a7d" stroke-width="2" opacity=".08" stroke-linecap="round">
      <path d="M80 160 C 130 144, 185 126, 232 104" fill="none"/><path d="M120 176 C 165 160, 215 142, 256 120" fill="none"/>
    </g>
    <g class="mist" fill="#fffdf8"><ellipse cx="120" cy="104" rx="86" ry="9" opacity=".28"/><ellipse cx="180" cy="88" rx="70" ry="7" opacity=".22"/><ellipse cx="150" cy="96" rx="60" ry="6" opacity=".18"/></g>
    <path d="M18 178 C 48 170 66 164 84 162 C 106 158 128 156 150 154 C 170 152 182 148 188 140 C 176 130 152 122 130 114 C 108 106 96 102 94 94 C 108 88 128 86 150 84 C 170 82 184 76 196 68 C 208 60 218 52 226 46" fill="none" stroke="#fff8ee" stroke-width="4.6" stroke-linecap="round" opacity=".92"/>
    <path class="p1-trail" pathLength="425.8" d="M18 178 C 48 170 66 164 84 162 C 106 158 128 156 150 154 C 170 152 182 148 188 140 C 176 130 152 122 130 114 C 108 106 96 102 94 94 C 108 88 128 86 150 84 C 170 82 184 76 196 68 C 208 60 218 52 226 46" fill="none" stroke="#ff8a70" stroke-width="4.6" stroke-linecap="round"/>
      <circle class="p1-pulse1" cx="50.8" cy="169.0" r="3.6"/>
      <circle class="p1-pulse2" cx="96.7" cy="159.9" r="3.6"/>
      <circle class="p1-pulse3" cx="143.3" cy="154.6" r="3.6"/>
      <circle class="p1-pulse4" cx="187.1" cy="141.2" r="3.6"/>
      <circle class="p1-pulse5" cx="147.4" cy="120.3" r="3.6"/>
      <circle class="p1-pulse6" cx="103.6" cy="103.6" r="3.6"/>
      <circle class="p1-pulse7" cx="125.9" cy="86.5" r="3.6"/>
      <circle class="p1-pulse8" cx="172.1" cy="79.6" r="3.6"/>
      <circle class="p1-pulse9" cx="209.0" cy="58.8" r="3.6"/>
      <circle class="p1-milebase p1-mb1" cx="52.1" cy="171.0" r="3.6"/><circle class="p1-mile p1-m1" cx="50.8" cy="169.0" r="3.6"/>
      <circle class="p1-milebase p1-mb2" cx="98.0" cy="161.9" r="3.6"/><circle class="p1-mile p1-m2" cx="96.7" cy="159.9" r="3.6"/>
      <circle class="p1-milebase p1-mb3" cx="144.6" cy="156.6" r="3.6"/><circle class="p1-mile p1-m3" cx="143.3" cy="154.6" r="3.6"/>
      <circle class="p1-milebase p1-mb4" cx="188.4" cy="143.2" r="3.6"/><circle class="p1-mile p1-m4" cx="187.1" cy="141.2" r="3.6"/>
      <circle class="p1-milebase p1-mb5" cx="148.7" cy="122.3" r="3.6"/><circle class="p1-mile p1-m5" cx="147.4" cy="120.3" r="3.6"/>
      <circle class="p1-milebase p1-mb6" cx="104.9" cy="105.6" r="3.6"/><circle class="p1-mile p1-m6" cx="103.6" cy="103.6" r="3.6"/>
      <circle class="p1-milebase p1-mb7" cx="127.2" cy="88.5" r="3.6"/><circle class="p1-mile p1-m7" cx="125.9" cy="86.5" r="3.6"/>
      <circle class="p1-milebase p1-mb8" cx="173.4" cy="81.6" r="3.6"/><circle class="p1-mile p1-m8" cx="172.1" cy="79.6" r="3.6"/>
      <circle class="p1-milebase p1-mb9" cx="210.3" cy="60.8" r="3.6"/><circle class="p1-mile p1-m9" cx="209.0" cy="58.8" r="3.6"/>
    <line x1="232" y1="48" x2="232" y2="16" stroke="#6b6f92" stroke-width="2.4" stroke-linecap="round"/>
    <path class="flag" d="M232 17 L254 24 L232 31 Z" fill="#ff8a70"/>
    <use href="#p1-star" class="burst b1" transform="translate(260,26) scale(1.1)"/>
    <use href="#p1-star" class="burst b2" transform="translate(218,14) scale(.8)"/>
    <use href="#p1-star" class="burst b3" transform="translate(244,7) scale(.7)"/>
    <use href="#p1-pine" transform="translate(30,166) scale(1.15)"/>
    <use href="#p1-pine" transform="translate(282,162) scale(1.3)"/>
    <use href="#p1-pine" transform="translate(256,172) scale(.85)"/>
    <g class="walker">
      <g transform="scale(1.3)"><g class="bob"><g class="sway">
        <!-- far leg + arm (softened, behind the torso) -->
        <path class="legL" d="M0 -8.5 L-4.5 -0.5" stroke="#5b608f" stroke-width="2.2" stroke-linecap="round" fill="none"/>
        <path class="armL" d="M0 -17 L-4.5 -10.5" stroke="#6a5da8" stroke-width="2.1" stroke-linecap="round" fill="none"/>
        <!-- backpack: always BEHIND the torso (drawn first), trails behind -->
        <g class="packbob">
          <rect x="-9.5" y="-20.5" width="7" height="11.5" rx="3.2" fill="#6555a0"/>
          <rect x="-9.5" y="-14.5" width="7" height="2.6" fill="#52448a"/>
          <rect x="-8.2" y="-18.2" width="4.4" height="3.2" rx="1.4" fill="#8a7cc4"/>
          <path d="M-3.6 -23.5 C -6.4 -19, -6.4 -13, -3.6 -9" fill="none" stroke="#6555a0" stroke-width="1.7" stroke-linecap="round"/>
          <path d="M-6.2 -8.5 L-3.8 -8.5 L-4 -5.8 L-6 -5.8 Z" fill="#ffb59e"/>
        </g>
        <!-- torso: violet jacket with a curved back -->
        <path d="M-2 -19.5 C -4 -15, -3.6 -10, -1.6 -7.4 L2.4 -7.4 C 3.4 -11, 3.2 -15.5, 2 -19.5 Z" fill="#7c6bb3"/>
        <path d="M-2 -19.5 C -4 -15, -3.6 -10, -1.6 -7.4 L0 -7.4 C -0.6 -11, -0.8 -15.5, -0.4 -19.5 Z" fill="#6555a0" opacity=".65"/>
        <!-- near arm + trekking pole -->
        <g class="pole">
          <g class="armR"><path d="M1 -16.5 L5.2 -10.5" stroke="#7c6bb3" stroke-width="2.3" stroke-linecap="round" fill="none"/></g>
          <line x1="5.2" y1="-10.5" x2="7.5" y2="0.5" stroke="#8a7cc4" stroke-width="1.5" stroke-linecap="round"/>
          <circle cx="5.2" cy="-10.5" r="1.3" fill="#f3c99e"/>
        </g>
        <!-- near leg with boot -->
        <g class="legR">
          <path d="M0 -8.5 L4.5 -0.8" stroke="#4a4e75" stroke-width="2.4" stroke-linecap="round" fill="none"/>
          <path d="M2.8 -1.6 L6.8 -1.2 L6.8 0.5 L2.8 0.5 Z" fill="#b07a52"/>
        </g>
        <!-- head: face, coral cap, bouncing ponytail -->
        <circle cx="0.6" cy="-22.5" r="4" fill="#f3c99e"/>
        <g class="ponytail"><path d="M-2.4 -25.5 C -6.5 -24, -7.8 -20, -6.4 -15.8 C -5 -18.4, -3.4 -19, -2.2 -21.4 Z" fill="#574b3a"/></g>
        <path d="M-3.4 -25.8 A4 4 0 0 1 4.6 -25.8 L7.2 -24.6 L4.6 -23.8 L-3.4 -23.8 Z" fill="#ff8a70"/>
      </g></g></g>
    </g>
  </g>
  <rect x="2" y="2" width="296" height="186" rx="18" fill="none" stroke="#ddd6f0"/>
</svg>
        
        
        
        
        </div>
      </div>`,
    submitLabel: "Try Objectives",
    enterClassName: "mgr-modal-enter",
    onSubmit: () => {
      // Swap the promo for the objectives manager (also closes over the
      // promo's onClose, which is a no-op here).
      openObjectivesManager();
    },
    onOpen: () => {
      // Clear secondary choice: the shared Cancel button is the explicit
      // "not now" path (dismissing anyway still counts as seen — promos
      // must never nag on every boot).
      const cancel = document.getElementById("modal-cancel");
      if (cancel) cancel.textContent = "Not now";
    },
    onClose: null,
  });
  return true;
}

// The boot sequence fades the full-screen loading overlay over 1s
// (white, 40% opacity + blur, above the modal). Showing the promo inside
// that window makes it look washed-out/translucent, so wait it out.
const PROMO_DELAY_MS = 1400;
const PROMO_RETRY_MS = 2000;
let promoTimer = null;
let promoQueued = false;

/**
 * Queue the objectives promo for this boot: wait briefly for the app to
 * settle, then show it — retrying a few times while another modal (e.g.
 * the time alert) owns the dialog, rather than barging in or giving up
 * for the whole session. The seen flag is only recorded once the promo
 * actually appears, so a deferred promo is never lost.
 */
export function scheduleObjectivesPromo(delayMs = PROMO_DELAY_MS) {
  if (promoQueued) return;
  promoQueued = true;
  const attempt = async (retriesLeft) => {
    promoTimer = null;
    try {
      // Already seen? Nothing to do this boot — don't keep retrying.
      const store = app.store;
      await store?.ensureSection?.("settings").catch(() => {});
      const settings = store?.getState?.()?.settings || store?.getSection?.("settings") || {};
      if (hasSeenPromo(settings, OBJECTIVES_PROMO_ID)) {
        promoQueued = false;
        return;
      }
      const shown = await maybeShowObjectivesPromo();
      if (shown) {
        promoQueued = false;
        return;
      }
    } catch (error) {
      console.error("objectives promo failed:", error);
    }
    // Another modal owns the dialog right now: wait and retry a few
    // times instead of barging in (or losing the promo for the session).
    if (retriesLeft > 0) {
      promoTimer = setTimeout(() => attempt(retriesLeft - 1), PROMO_RETRY_MS);
    } else {
      promoQueued = false;
    }
  };
  promoTimer = setTimeout(() => attempt(5), delayMs);
}
