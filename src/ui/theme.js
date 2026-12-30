// Settings modal with a sidebar. It holds two sections:
//   - Style   - colour palette, styling and padding (the original picker)
//   - Profile - account card (signed-in email/logout or login/sign-up) plus
//               the display-name editor. The Friends modal (QR, invite link,
//               friend cards) is separate and owned by ui/friends.js.
// Style remains three independent choices stacked in one tab:
//   1. Colour palette  - grey / dark blue / paper orange / ocean blue /
//                        forest green / plum
//   2. Corner roundness - a five-stop slider from square to rounded that
//                         previews border radii live and saves on release
//   3. Padding         - a 70-130% slider that scales all spacing from one unit
// Colour, corner roundness and padding are saved together as one normalized
// setting. The minimum number of agenda days is a separate display preference.

import {
  PALETTES,
  STYLES,
  DEFAULT_THEME,
  PADDING_MIN,
  PADDING_MAX,
  PADDING_STEP,
  DEFAULT_AGENDA_MIN_DAYS,
  AGENDA_MIN_DAYS_OPTIONS,
  DEFAULT_AGENDA_WEEK_START,
  AGENDA_WEEK_START_OPTIONS,
  normalizeTheme,
  normalizePalette,
  normalizeStyle,
  normalizePadding,
  normalizeAgendaMinDays,
  normalizeAgendaWeekStart,
  agendaWeekStartName,
  getPalette,
  getStyle,
  styleIndex,
  nextPalette,
  nextStyle,
} from "../core/theme.js";
import {
  readStoredTheme,
  saveTheme,
  readStoredAgendaMinDays,
  saveAgendaMinDays,
  readStoredAgendaWeekStart,
  saveAgendaWeekStart,
} from "../io/theme.js";
import { escapeHtml } from "../core/tasks.js";
import { app } from "./context.js";
import { showModal, closeModal } from "./modal.js";
import {
  mountDisplayNameEditor,
  unmountDisplayNameEditor,
  refreshDisplayNameEditor,
  isDisplayNameEditorMounted,
  isFriendsPanelMounted,
} from "./friends.js";
import {
  getObjectiveVariant,
  renderVariantPickerHtml,
  handleObjectivePanelClick,
} from "./objectives.js";


const SETTINGS_TABS = ["style", "objectives", "profile"];
const THEME_TRANSITION_CLASS = "theme-transition";
const THEME_TRANSITION_MS = 1050;

let activeTheme = DEFAULT_THEME;
let activeAgendaMinDays = DEFAULT_AGENDA_MIN_DAYS;
let activeAgendaWeekStart = DEFAULT_AGENDA_WEEK_START;
let activeSettingsTab = "style";
let styleModalOpen = false;
let initialized = false;
let themeTransitionTimer = null;

// Keep the temporary transition class on <html> just past the 1s CSS morph so
// palette colours ease from the old look to the new one, then drop it so normal
// hover and press transitions stay snappy.
function beginThemeTransition(root) {
  if (!root?.classList?.add) return;
  if (themeTransitionTimer !== null) {
    clearTimeout(themeTransitionTimer);
    themeTransitionTimer = null;
  }
  root.classList.add(THEME_TRANSITION_CLASS);
  themeTransitionTimer = setTimeout(() => {
    themeTransitionTimer = null;
    root.classList.remove(THEME_TRANSITION_CLASS);
  }, THEME_TRANSITION_MS);
}

export function getActiveTheme() {
  return activeTheme;
}

export function getAgendaMinDays() {
  return activeAgendaMinDays;
}

export function getAgendaWeekStart() {
  return activeAgendaWeekStart;
}

function agendaDaysLabel(days) {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

export function applyTheme(value, { persist = true, animate = true } = {}) {
  const theme = normalizeTheme(value);
  const palette = getPalette(theme.color);
  const styling = getStyle(theme.style);
  activeTheme = theme;

  const root = document.documentElement;
  if (root) {
    const previousColor = root.getAttribute("data-color");
    const previousStyle = root.getAttribute("data-style");
    const previousPadding = root.getAttribute("data-padding");
    const changed = previousColor !== null && (
      previousColor !== theme.color ||
      previousStyle !== theme.style ||
      previousPadding !== String(theme.padding)
    );
    if (changed && animate) beginThemeTransition(root);
    root.setAttribute("data-color", theme.color);
    root.setAttribute("data-style", theme.style);
    root.setAttribute("data-padding", String(theme.padding));
    root.style?.setProperty?.("color-scheme", palette.scheme);
    root.style?.setProperty?.("--pad-scale", String(theme.padding / 100));
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", palette.themeColor);

  const button = document.getElementById("btn-style");
  if (button) {
    button.dataset.color = theme.color;
    button.dataset.style = theme.style;
    button.dataset.padding = String(theme.padding);
    button.dataset.theme = `${theme.color}:${theme.style}`;
    button.setAttribute(
      "aria-label",
      `Settings: ${palette.name} colour with ${styling.name} corners, ${theme.padding}% padding`
    );
    button.title = `Open settings. Current style: ${palette.name} + ${styling.name} corners, ${theme.padding}% padding.`;
  }

  if (persist) {
    if (app.store && typeof app.store.saveTheme === "function") app.store.saveTheme(theme);
    else saveTheme(theme);
  }
  return theme;
}

function previewMarkup(id) {
  return `<span class="style-option-preview style-preview-${id}" aria-hidden="true"><span></span><span></span><span></span></span>`;
}

function colorOptionMarkup({ item, index, selected }) {
  return `<button type="button" class="style-option${selected ? " active" : ""}" data-color-id="${item.id}" role="radio" aria-checked="${selected}">
    ${previewMarkup(item.id)}
    <span class="style-option-text"><strong>${index + 1}. ${item.name}</strong></span>
    <span class="style-option-check" aria-hidden="true">${selected ? "V" : ""}</span>
  </button>`;
}

const STYLING_MAGNET_POWER = 1.6;
const SLIDER_STEP = "0.01";
const STYLING_SNAP_DURATION = 220;

let stylingSnap = null;
let stylingDragActive = false;
let paddingDragActive = false;

function stylingPosition(index) {
  return STYLES.length > 1 ? (index / (STYLES.length - 1)) * 100 : 0;
}

function clampStylingPosition(value) {
  if (!Number.isFinite(value)) return STYLES.length - 1;
  return Math.min(STYLES.length - 1, Math.max(0, value));
}

function nearestStyleIndex(value) {
  return clampStylingPosition(Math.round(clampStylingPosition(value)));
}

// Magnetic curve across one half-step: the thumb slows and lingers near each
// preset tick, then glides faster through the gap. It stays continuous right
// through the midpoint so the handoff to the next preset never jumps.
function magneticStylingPosition(value) {
  const raw = clampStylingPosition(value);
  const nearest = Math.round(raw);
  const delta = raw - nearest;
  const distance = Math.abs(delta);
  if (distance === 0) return raw;
  const u = Math.min(1, distance / 0.5);
  const pulled = 0.5 * Math.pow(u, STYLING_MAGNET_POWER);
  return nearest + Math.sign(delta) * pulled;
}

function formatSliderValue(value) {
  return String(Math.round(value * 100) / 100);
}

// The thumb morphs with the slider position: 0% (square) at the Square stop to
// 50% (circle) at Rounded, so its shape previews the chosen roundness.
function stylingThumbRadius(position) {
  const clamped = clampStylingPosition(position);
  const progress = STYLES.length > 1 ? clamped / (STYLES.length - 1) : 1;
  return `${Math.round(progress * 50 * 100) / 100}%`;
}

function paintStylingThumbRadius(slider, position) {
  if (!slider?.style?.setProperty) return;
  slider.style.setProperty("--styling-thumb-radius", stylingThumbRadius(position));
}

function stylingNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function cancelStylingSnap() {
  if (!stylingSnap) return;
  stylingSnap.cancelled = true;
  stylingSnap.cancel?.();
  stylingSnap = null;
}

function scheduleStylingFrame(callback) {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(callback);
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
    };
  }
  const id = setTimeout(callback, 16);
  return () => clearTimeout(id);
}

// Let the thumb ease onto the nearest preset after release instead of jumping.
function startStylingSnap(fromPosition, targetIndex) {
  cancelStylingSnap();
  const target = clampStylingPosition(targetIndex);
  const start = clampStylingPosition(fromPosition);
  const finish = () => {
    const slider = document.getElementById("style-styling-slider");
    if (slider) {
      const next = String(target);
      if (String(slider.value) !== next) slider.value = next;
      paintStylingThumbRadius(slider, target);
    }
  };
  if (Math.abs(start - target) < 0.005) {
    finish();
    return;
  }
  const token = { cancelled: false, cancel: null };
  stylingSnap = token;
  const startedAt = stylingNow();
  const frame = () => {
    if (token.cancelled) return;
    const progress = Math.min(1, (stylingNow() - startedAt) / STYLING_SNAP_DURATION);
    const eased = 1 - Math.pow(1 - progress, 3);
    const position = start + (target - start) * eased;
    const slider = document.getElementById("style-styling-slider");
    if (slider) {
      const next = formatSliderValue(position);
      if (String(slider.value) !== next) slider.value = next;
      paintStylingThumbRadius(slider, position);
    }
    if (progress < 1) {
      token.cancel = scheduleStylingFrame(frame);
    } else {
      stylingSnap = null;
      finish();
    }
  };
  token.cancel = scheduleStylingFrame(frame);
}

function stylingTicksMarkup(currentIndex) {
  return STYLES.map((style, index) => {
    const active = index === currentIndex ? " active" : "";
    return `<span class="style-styling-tick${active}" data-style-tick="${style.id}" style="left: ${stylingPosition(index)}%"></span>`;
  }).join("");
}

export function renderStylePanel() {
  const colorOptions = PALETTES.map((item, index) =>
    colorOptionMarkup({ item, index, selected: item.id === activeTheme.color })
  ).join("");
  const currentStyleIndex = styleIndex(activeTheme.style);
  const currentStyling = STYLES[currentStyleIndex];
  const agendaDayOptions = AGENDA_MIN_DAYS_OPTIONS.map((days) =>
    `<option value="${days}"${days === activeAgendaMinDays ? " selected" : ""}>${agendaDaysLabel(days)}</option>`
  ).join("");
  const agendaWeekStartOptions = AGENDA_WEEK_START_OPTIONS.map((option) =>
    `<option value="${option.value}"${option.value === activeAgendaWeekStart ? " selected" : ""}>${option.name}</option>`
  ).join("");

  return `<div class="style-panel" id="style-panel">
    <section class="style-section" aria-labelledby="style-section-colour-title">
      <div class="style-section-head">
        <h4 class="style-section-title" id="style-section-colour-title">Colour palette</h4>
      </div>
      <div class="style-grid style-grid-colors" role="radiogroup" aria-label="Colour palette">${colorOptions}</div>
    </section>
    <section class="style-section style-section-styling" aria-labelledby="style-section-styling-title">
      <div class="style-section-head">
        <h4 class="style-section-title" id="style-section-styling-title">Corner roundness</h4>
        <output class="style-styling-value" id="style-styling-value" for="style-styling-slider">${currentStyling.name}</output>
      </div>
      <div class="style-styling-control">
        <div class="style-styling-track">
          <input type="range" class="style-styling-slider" id="style-styling-slider" data-styling-slider min="0" max="${STYLES.length - 1}" step="${SLIDER_STEP}" value="${currentStyleIndex}" style="--styling-thumb-radius: ${stylingThumbRadius(currentStyleIndex)}" aria-label="Corner roundness" aria-valuetext="${currentStyling.name} corners">
          <div class="style-styling-ticks" aria-hidden="true">${stylingTicksMarkup(currentStyleIndex)}</div>
        </div>
      </div>
      <div class="style-styling-scale" aria-hidden="true"><span>Square</span><span>Rounded</span></div>
    </section>
    <section class="style-section style-section-padding" aria-labelledby="style-section-padding-title">
      <div class="style-section-head">
        <h4 class="style-section-title" id="style-section-padding-title">Padding</h4>
        <output class="style-padding-value" id="style-padding-value" for="style-padding-slider">${activeTheme.padding}%</output>
      </div>
      <input type="range" class="style-padding-slider" id="style-padding-slider" data-padding-slider min="${PADDING_MIN}" max="${PADDING_MAX}" step="${PADDING_STEP}" value="${activeTheme.padding}" aria-label="Padding" aria-valuetext="${activeTheme.padding}% padding">
      <div class="style-padding-scale" aria-hidden="true"><span>Compact</span><span>Balanced</span><span>Roomy</span></div>
    </section>
    <section class="style-section style-section-agenda" aria-labelledby="style-section-agenda-title">
      <div class="style-section-head">
        <h4 class="style-section-title" id="style-section-agenda-title">Minimum agenda days</h4>
        <output class="style-agenda-days-value" id="style-agenda-days-value" for="style-agenda-days-select">${agendaDaysLabel(activeAgendaMinDays)}</output>
      </div>
      <select class="style-agenda-days-select" id="style-agenda-days-select" data-agenda-days-select aria-label="Minimum agenda days">${agendaDayOptions}</select>
      <div class="style-section-head style-week-start-head">
        <h4 class="style-section-title" id="style-section-week-start-title">Start of the week</h4>
        <output class="style-agenda-week-start-value" id="style-agenda-week-start-value" for="style-agenda-week-start-select">${agendaWeekStartName(activeAgendaWeekStart)}</output>
      </div>
      <select class="style-agenda-week-start-select" id="style-agenda-week-start-select" data-agenda-week-start-select aria-label="Start of the week">${agendaWeekStartOptions}</select>
    </section>
  </div>`;
}

function renderAccountPanel() {
  const user = app.auth?.currentUser?.() || null;
  if (user) {
    const email = escapeHtml(user.email || "your account");
    return `<div class="account-panel" id="account-panel">
      <p class="account-panel-intro">Manage the account signed in on this device.</p>
      <div class="account-card account-card-signed-in">
        <span class="account-card-label">Signed in as</span>
        <strong class="account-email" id="account-email">${email}</strong>
        <p class="account-note">Your tasks, progress and style settings are saved to your account and can sync across devices.</p>
        <div class="account-actions">
          <button type="button" class="btn btn-secondary" id="settings-account-logout" data-settings-action="logout">Log out</button>
        </div>
      </div>
    </div>`;
  }
  return `<div class="account-panel" id="account-panel">
    <p class="account-panel-intro">You're not logged in.</p>
    <div class="account-card">
      <strong class="account-card-title">Log in or sign up</strong>
      <p class="account-note">Log in to an existing account or sign up to save your progress and keep your settings in sync across devices.</p>
      <div class="account-actions">
        <button type="button" class="btn btn-primary" id="settings-account-signup" data-settings-action="signup">Sign up</button>
        <button type="button" class="btn btn-secondary" id="settings-account-login" data-settings-action="login">Log in</button>
      </div>
    </div>
  </div>`;
}

function renderProfilePanel() {
  return `<div class="profile-panel" id="profile-panel">
    ${renderAccountPanel()}
    <div id="profile-name-panel" class="profile-name-panel"></div>
    <p class="legal-link-row"><button type="button" class="btn btn-secondary btn-sm" data-legal-link>Informations légales</button></p>
  </div>`;
}

function renderObjectivesSettingsPanel() {
  return `<div class="profile-panel" id="objectives-settings-panel">
    ${renderVariantPickerHtml()}
  </div>`;
}

export function renderSettingsPanel() {
  const tab = normalizeSettingsTab(activeSettingsTab);
  const styleActive = tab === "style";
  const objectivesActive = tab === "objectives";
  const profileActive = tab === "profile";
  return `<div class="settings-panel" id="settings-panel">
    <aside class="settings-sidebar" aria-label="Settings sections">
      <nav class="settings-nav" aria-label="Settings sections">
        <button type="button" class="settings-tab${styleActive ? " active" : ""}" data-settings-tab="style"${styleActive ? ' aria-current="page"' : ""}>Style</button>
        <button type="button" class="settings-tab${objectivesActive ? " active" : ""}" data-settings-tab="objectives"${objectivesActive ? ' aria-current="page"' : ""}>Objectives</button>
      </nav>
      <div class="settings-sidebar-bottom">
        <button type="button" class="settings-tab settings-tab-profile${profileActive ? " active" : ""}" data-settings-tab="profile"${profileActive ? ' aria-current="page"' : ""}>Profile</button>
      </div>
    </aside>
    <div class="settings-content" id="settings-content">
      ${styleActive ? renderStylePanel() : objectivesActive ? renderObjectivesSettingsPanel() : renderProfilePanel()}
    </div>
  </div>`;
}

function normalizeSettingsTab(tab) {
  return SETTINGS_TABS.includes(tab) ? tab : "style";
}

function repaintSettingsPanel() {
  cancelStylingSnap();
  stopStylingDrag();
  stylingDragActive = false;
  paddingDragActive = false;
  if (!styleModalOpen) return;
  const body = document.getElementById("modal-body");
  if (body) body.innerHTML = renderSettingsPanel();
  if (normalizeSettingsTab(activeSettingsTab) === "profile" && isDisplayNameEditorMounted()) {
    refreshDisplayNameEditor();
  }
}

export function selectSettingsTab(tab) {
  cancelStylingSnap();
  stopStylingDrag();
  stylingDragActive = false;
  paddingDragActive = false;
  activeSettingsTab = normalizeSettingsTab(tab);
  repaintSettingsPanel();
  if (!styleModalOpen) return activeSettingsTab;
  if (activeSettingsTab === "profile") {
    if (!isDisplayNameEditorMounted()) mountDisplayNameEditor({ reset: true });
  } else if (isDisplayNameEditorMounted()) {
    unmountDisplayNameEditor();
  }
  return activeSettingsTab;
}

function syncPaletteReadout(color) {
  for (const option of document.querySelectorAll(".style-option[data-color-id]")) {
    const selected = option.getAttribute("data-color-id") === color;
    option.classList.toggle("active", selected);
    option.setAttribute("aria-checked", selected ? "true" : "false");
    const check = option.querySelector(".style-option-check");
    if (check) check.textContent = selected ? "V" : "";
  }
}

export function selectPalette(id, { persist = true } = {}) {
  const applied = applyTheme(
    { color: normalizePalette(id), style: activeTheme.style, padding: activeTheme.padding },
    { persist }
  );
  // Update the palette cards in place; rebuilding the whole settings panel on
  // every palette click is unnecessary and causes a visible hitch.
  syncPaletteReadout(applied.color);
  return applied;
}

function paintStylingReadout(styling, visualPosition, { updateSlider = true } = {}) {
  const value = document.getElementById("style-styling-value");
  if (value) value.textContent = styling.name;
  const slider = document.getElementById("style-styling-slider");
  if (slider) {
    if (updateSlider) {
      const next = formatSliderValue(visualPosition);
      if (String(slider.value) !== next) slider.value = next;
    }
    paintStylingThumbRadius(slider, visualPosition);
    slider.setAttribute("aria-valuetext", `${styling.name} corners`);
  }
  for (const tick of document.querySelectorAll(".style-styling-tick")) {
    tick.classList.toggle("active", tick.getAttribute("data-style-tick") === styling.id);
  }
}

function syncStylingReadout(theme, { sliderPosition = null } = {}) {
  const index = styleIndex(theme.style);
  const styling = getStyle(theme.style);
  const hasPosition = Number.isFinite(sliderPosition);
  const rawPosition = hasPosition ? clampStylingPosition(sliderPosition) : index;
  const visualPosition = hasPosition ? magneticStylingPosition(rawPosition) : index;
  paintStylingReadout(styling, visualPosition, { updateSlider: true });
}

// Drag preview: applies the nearest corner-roundness preset to the page live
// (without persisting or running the page-wide colour transition) so the
// registered radius tokens morph smoothly between presets, and updates the
// readout, ticks and thumb. The release saves the chosen preset once.
function previewStylingDrag(raw) {
  const index = nearestStyleIndex(raw);
  const styling = STYLES[index];
  if (activeTheme.style !== styling.id) {
    applyTheme(
      { color: activeTheme.color, style: styling.id, padding: activeTheme.padding },
      { persist: false, animate: false }
    );
  }
  const visualPosition = magneticStylingPosition(raw);
  paintStylingReadout(styling, visualPosition, { updateSlider: true });
}

export function selectStyling(id, { persist = true, repaint = true, sliderPosition = null, paint = true } = {}) {
  const applied = applyTheme(
    { color: activeTheme.color, style: normalizeStyle(id), padding: activeTheme.padding },
    { persist }
  );
  if (repaint) repaintSettingsPanel();
  else if (paint) syncStylingReadout(applied, { sliderPosition });
  return applied;
}

function syncPaddingReadout(theme) {
  const value = document.getElementById("style-padding-value");
  if (value) value.textContent = `${theme.padding}%`;
  const slider = document.getElementById("style-padding-slider");
  if (slider) {
    const next = String(theme.padding);
    if (String(slider.value) !== next) slider.value = next;
    slider.setAttribute("aria-valuetext", `${theme.padding}% padding`);
  }
}

// Drag preview for padding: updates the readout and slider position only. The
// page padding and saved setting change when the slider is released.
function previewPaddingDrag(raw) {
  const padding = normalizePadding(raw);
  const value = document.getElementById("style-padding-value");
  if (value) value.textContent = `${padding}%`;
  const slider = document.getElementById("style-padding-slider");
  if (slider) {
    const next = String(padding);
    if (String(slider.value) !== next) slider.value = next;
    slider.setAttribute("aria-valuetext", `${padding}% padding`);
  }
}

export function selectPadding(value, { persist = true, repaint = true } = {}) {
  const applied = applyTheme(
    {
      color: activeTheme.color,
      style: activeTheme.style,
      padding: normalizePadding(value),
    },
    { persist }
  );
  if (repaint) repaintSettingsPanel();
  else syncPaddingReadout(applied);
  return applied;
}

export function selectTheme(value, { persist = true } = {}) {
  const applied = applyTheme(value, { persist });
  repaintSettingsPanel();
  return applied;
}

function syncAgendaDaysReadout(days) {
  const value = document.getElementById("style-agenda-days-value");
  if (value) value.textContent = agendaDaysLabel(days);
  const select = document.getElementById("style-agenda-days-select");
  if (select) {
    const next = String(days);
    if (String(select.value) !== next) select.value = next;
    select.setAttribute("aria-valuetext", agendaDaysLabel(days));
  }
}

export function selectAgendaMinDays(value, { persist = true } = {}) {
  const minDays = normalizeAgendaMinDays(value);
  activeAgendaMinDays = minDays;
  syncAgendaDaysReadout(minDays);
  if (persist) saveAgendaMinDays(minDays);
  app.render?.agenda?.();
  return minDays;
}

function syncAgendaWeekStartReadout(weekStart) {
  const value = document.getElementById("style-agenda-week-start-value");
  if (value) value.textContent = agendaWeekStartName(weekStart);
  const select = document.getElementById("style-agenda-week-start-select");
  if (select) {
    const next = String(weekStart);
    if (String(select.value) !== next) select.value = next;
    select.setAttribute("aria-valuetext", agendaWeekStartName(weekStart));
  }
}

export function selectAgendaWeekStart(value, { persist = true } = {}) {
  const weekStart = normalizeAgendaWeekStart(value);
  activeAgendaWeekStart = weekStart;
  app.agendaWeekStart = weekStart;
  syncAgendaWeekStartReadout(weekStart);
  if (persist) saveAgendaWeekStart(weekStart);
  app.render?.agenda?.();
  return weekStart;
}

export function cyclePalette(step = 1) {
  return selectPalette(nextPalette(activeTheme.color, step));
}

export function cycleStyling(step = 1) {
  return selectStyling(nextStyle(activeTheme.style, step));
}

// Backwards-friendly alias: cycles the colour palette.
export function cycleTheme(step = 1) {
  return cyclePalette(step);
}

function handleSettingsClosed() {
  cancelStylingSnap();
  stopStylingDrag();
  stylingDragActive = false;
  paddingDragActive = false;
  styleModalOpen = false;
  unmountDisplayNameEditor();
}

export function openSettingsPanel(tab = "style", options = {}) {
  const nextTab = normalizeSettingsTab(tab);
  cancelStylingSnap();
  stopStylingDrag();
  stylingDragActive = false;
  paddingDragActive = false;
  if (isFriendsPanelMounted()) closeModal("modal");
  styleModalOpen = true;
  activeSettingsTab = nextTab;
  showModal({
    title: "Settings",
    bodyHtml: renderSettingsPanel(),
    submitLabel: "Close",
    onSubmit: () => closeModal("modal"),
    onClose: handleSettingsClosed,
  });
  const cancel = document.getElementById("modal-cancel");
  if (cancel) cancel.style.display = "none";
  if (nextTab === "profile") {
    mountDisplayNameEditor({ reset: true });
  }
}

export function openStylePicker() {
  return openSettingsPanel("style");
}

export function openProfileSettings(options = {}) {
  return openSettingsPanel("profile", options);
}

async function handleSettingsAction(action) {
  if (action === "signup" || action === "login") {
    const openAuth = action === "signup" ? app.actions.openSignup : app.actions.openLogin;
    if (typeof openAuth !== "function") return;
    // Close the settings modal chrome first so the auth form gets the shared
    // cancel button back (the picker hides it) and owns the modal cleanly.
    closeModal("modal");
    openAuth();
    return;
  }
  if (action === "logout") {
    try {
      await app.auth?.logOut?.();
    } catch (error) {
      console.error("Log out failed:", error);
    }
    repaintSettingsPanel();
  }
}

function handlePanelClick(event) {
  if (!styleModalOpen) return;
  const target = event?.target;
  if (!target || typeof target.closest !== "function") return;

  const settingsTab = target.closest("[data-settings-tab]");
  if (settingsTab) {
    selectSettingsTab(settingsTab.getAttribute("data-settings-tab"));
    return;
  }
  const legalLink = target.closest("[data-legal-link]");
  if (legalLink) {
    const opened = globalThis.open?.("./legal.html", "_blank", "noopener");
    if (!opened) location.assign?.("./legal.html"); // popup blocked: same-tab fallback
    return;
  }
  const settingsAction = target.closest("[data-settings-action]");
  if (settingsAction) {
    handleSettingsAction(settingsAction.getAttribute("data-settings-action"));
    return;
  }
  if (handleObjectivePanelClick(event)) return;
  const colorOption = target.closest("[data-color-id]");
  if (colorOption) {
    selectPalette(colorOption.getAttribute("data-color-id"));
  }
}

function sliderTarget(event, attribute) {
  const target = event?.target;
  if (!target) return null;
  if (typeof target.closest === "function") return target.closest(`[${attribute}]`);
  return target.hasAttribute?.(attribute) ? target : null;
}

function stylingSection() {
  return document.querySelector(".style-section-styling");
}

function stopStylingDrag() {
  stylingSection()?.classList.remove("dragging");
}

function handlePanelInput(event) {
  if (!styleModalOpen) return;
  const stylingSlider = sliderTarget(event, "data-styling-slider");
  if (stylingSlider) {
    cancelStylingSnap();
    stylingDragActive = true;
    stylingSection()?.classList.add("dragging");
    previewStylingDrag(Number(stylingSlider.value));
    return;
  }
  const paddingSlider = sliderTarget(event, "data-padding-slider");
  if (paddingSlider) {
    paddingDragActive = true;
    previewPaddingDrag(paddingSlider.value);
  }
}

function handlePanelRelease(event) {
  if (!styleModalOpen) return;
  const stylingSlider = sliderTarget(event, "data-styling-slider");
  if (stylingSlider) {
    if (!stylingDragActive && (event?.type !== "change" || stylingSnap)) return;
    stylingDragActive = false;
    const raw = Number(stylingSlider.value);
    const index = nearestStyleIndex(raw);
    const styleId = STYLES[index].id;
    stopStylingDrag();
    // The live drag applied the style to the page already, so always persist
    // here; the release is the only point that saves the choice.
    const fromPosition = clampStylingPosition(raw);
    selectStyling(styleId, { repaint: false, paint: false });
    paintStylingReadout(STYLES[index], fromPosition, { updateSlider: false });
    startStylingSnap(fromPosition, index);
    return;
  }
  const agendaDaysSelect = sliderTarget(event, "data-agenda-days-select");
  if (agendaDaysSelect) {
    const next = normalizeAgendaMinDays(agendaDaysSelect.value);
    if (next !== activeAgendaMinDays) selectAgendaMinDays(next);
    else syncAgendaDaysReadout(next);
    return;
  }
  const agendaWeekStartSelect = sliderTarget(event, "data-agenda-week-start-select");
  if (agendaWeekStartSelect) {
    const next = normalizeAgendaWeekStart(agendaWeekStartSelect.value);
    if (next !== activeAgendaWeekStart) selectAgendaWeekStart(next);
    else syncAgendaWeekStartReadout(next);
    return;
  }
  const paddingSlider = sliderTarget(event, "data-padding-slider");
  if (!paddingSlider) return;
  if (!paddingDragActive && event?.type !== "change") return;
  paddingDragActive = false;
  const padding = normalizePadding(paddingSlider.value);
  if (activeTheme.padding === padding) {
    syncPaddingReadout(activeTheme);
    return;
  }
  selectPadding(padding, { repaint: false });
}

const STYLING_KEY_STEPS = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
};

function handlePanelKeydown(event) {
  if (!styleModalOpen) return;
  const slider = sliderTarget(event, "data-styling-slider");
  if (!slider) return;
  const key = event?.key;
  let nextIndex = null;
  if (Object.prototype.hasOwnProperty.call(STYLING_KEY_STEPS, key)) {
    nextIndex = styleIndex(activeTheme.style) + STYLING_KEY_STEPS[key];
  } else if (key === "Home" || key === "PageDown") {
    nextIndex = 0;
  } else if (key === "End" || key === "PageUp") {
    nextIndex = STYLES.length - 1;
  }
  if (nextIndex === null) return;
  event.preventDefault?.();
  cancelStylingSnap();
  stopStylingDrag();
  stylingDragActive = false;
  const clamped = Math.min(STYLES.length - 1, Math.max(0, nextIndex));
  selectStyling(STYLES[clamped].id, { repaint: false });
}

export function initTheme() {
  if (initialized) return activeTheme;
  initialized = true;
  getObjectiveVariant();
  const stored = readStoredTheme();
  activeAgendaMinDays = readStoredAgendaMinDays();
  activeAgendaWeekStart = readStoredAgendaWeekStart();
  app.agendaWeekStart = activeAgendaWeekStart;
  // Boot only paints the stored preference; the store's local backend (or
  // Firebase when signed in) owns persistence and one-time legacy migration.
  applyTheme(stored.theme, { persist: false });
  document.getElementById("btn-style")?.addEventListener("click", () => openStylePicker());
  const modalBody = document.getElementById("modal-body");
  modalBody?.addEventListener("click", handlePanelClick);
  modalBody?.addEventListener("input", handlePanelInput);
  modalBody?.addEventListener("change", handlePanelRelease);
  modalBody?.addEventListener("pointerup", handlePanelRelease);
  modalBody?.addEventListener("pointercancel", handlePanelRelease);
  modalBody?.addEventListener("keydown", handlePanelKeydown);
  return activeTheme;
}
