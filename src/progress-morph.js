// The ring is one stroke that uncoils into the bar. One number per indicator (t: 0 ring, 1 bar) drives everything.
export const expandedProgressGroups = new Set();
export const hoverOnlyProgressGroups = new Set();
export const taskProgressGroupKey = (id) => `task:${id}`;
export const timeScaleProgressGroupKey = (id) => `time-scale:${id}`;
export const friendTaskProgressGroupKey = (friendUid, taskId) => `friend:${friendUid}:${taskId}`;

const ITEMS = ".task-progress-row, .time-scale-progress-block";
const BARS = ".task-progress-bar, .time-scale-progress-bar";
const SCALE_LABELS = ".time-scale-progress-meta";
const SUMMARIES = ".task-progress-summary, .time-scale-progress-summary";
const SUMMARY_PROPERTIES = ["left", "top", "width", "height", "right", "bottom"];
const GROUPS = ".task-progress-list, .time-scale-progress-section";
const STAGGER = 55;
const LABEL_REST_OFFSET = 2.05;
const DETAIL_OVERLAY_PROPERTIES = ["position", "left", "top", "width", "height", "z-index", "pointer-events"];
const detailOverlayStyles = new WeakMap();
const clamp = (v) => Math.max(0, Math.min(1, v));
export const ease = (v) => { v = clamp(v); return v * v * v * (v * (v * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const duration = () => {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--progress-morph-duration").trim();
  return (parseFloat(v) || 0) * (v.endsWith("ms") ? 1 : 1000);
};
const fadeDuration = () => {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--progress-morph-fade-duration").trim();
  return (parseFloat(v) || 0) * (v.endsWith("ms") ? 1 : 1000);
};
// Rail hover has its own snappier clock so hover answers instantly and a
// mid-flight reversal stays on the same timing as the rail width and the
// header-piece flight (all three share `hoverMs` in `morphRail`).
const hoverDuration = () => {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--time-scale-hover-duration").trim();
  const ms = (parseFloat(v) || 0) * (v.endsWith("ms") ? 1 : 1000);
  return ms > 0 ? ms : (duration() || 520);
};

const ownerOf = (el) => el.closest(".task, .time-scale, .friend-task") || el;
function boxInOwner(el, owner = ownerOf(el)) {
  const card = owner.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left - card.left, y: r.top - card.top, w: r.width, h: r.height };
}
function box(bar) {
  return boxInOwner(bar, ownerOf(bar));
}
const scaleLabelOf = (bar) => bar.closest(ITEMS)?.querySelector(SCALE_LABELS) || null;
function restScaleLabel(label, open) {
  label.style.removeProperty("transform");
  label.style.setProperty("--label-offset", `${open ? 0 : LABEL_REST_OFFSET}rem`);
}
function captureScaleLabel(bar, open) {
  const label = scaleLabelOf(bar);
  if (!label) return;
  restScaleLabel(label, open);
  bar[open ? "_labelOpen" : "_labelClosed"] = boxInOwner(label, ownerOf(bar));
}
function clearSummaryGeometry(bar) {
  const summary = bar.querySelector(SUMMARIES);
  if (!summary) return;
  SUMMARY_PROPERTIES.forEach((property) => summary.style.removeProperty(property));
}
function settleScaleLabel(bar, open) {
  const label = scaleLabelOf(bar);
  delete bar._labelClosed;
  delete bar._labelOpen;
  if (label) restScaleLabel(label, open);
  clearSummaryGeometry(bar);
}

function pinDetailOverlay(item) {
  const rect = item.getBoundingClientRect();
  if (!detailOverlayStyles.has(item)) {
    detailOverlayStyles.set(item, new Map(DETAIL_OVERLAY_PROPERTIES.map((property) => [
      property,
      [item.style.getPropertyValue(property), item.style.getPropertyPriority(property)]
    ])));
  }
  item.style.position = "fixed";
  item.style.left = `${rect.left}px`;
  item.style.top = `${rect.top}px`;
  item.style.width = `${rect.width}px`;
  item.style.height = `${rect.height}px`;
  item.style.zIndex = "10";
  item.style.pointerEvents = "none";
}

function restoreDetailOverlay(item) {
  const originalStyles = detailOverlayStyles.get(item);
  if (!originalStyles) return;
  originalStyles.forEach(([value, priority], property) => {
    if (value) item.style.setProperty(property, value, priority);
    else item.style.removeProperty(property);
  });
  detailOverlayStyles.delete(item);
}

function fitIndicatorLabel(label, diameter) {
  const text = label.textContent || "";
  if (label._fitText === text && label._fitDiameter === diameter) return;

  const baseFontSize = label._baseFontSize ?? parseFloat(getComputedStyle(label).fontSize);
  if (!Number.isFinite(baseFontSize)) return;
  label._baseFontSize = baseFontSize;
  label.style.fontSize = `${baseFontSize}px`;
  const range = document.createRange();
  range.selectNodeContents(label);
  const textWidth = range.getBoundingClientRect().width;
  const maxWidth = diameter * 0.68;
  const fontSize = textWidth > maxWidth ? baseFontSize * maxWidth / textWidth : baseFontSize;
  label.style.fontSize = `${fontSize}px`;
  label._fitText = text;
  label._fitDiameter = diameter;
}

function draw(bar) {
  const svg = bar.querySelector(".progress-morph-shape");
  const item = bar.closest(ITEMS);
  if (!svg || !item || !bar.offsetWidth) return;
  const t = bar._t ?? 0;
  // Rail flights pin the item (and its frame) at the expanded destination
  // box for the whole animation, so `draw()` must NOT re-read the live box:
  // the rail width animates underneath it and every re-wrap moved the live
  // origin, teleporting the coil/labels by that delta. In pinned
  // coordinates `_closed`/`_open`/`_morphFrame.now` were all re-expressed
  // relative to the pinned item up front (see `morphRail`).
  const frame = bar._morphFrame;
  const pinnedItem = !!(frame?.pinnedItem && frame.now);
  // Read the live box only when the frame isn't pinned: pinned flights must
  // never re-read a box whose layout is mid-animation underneath them.
  const live = pinnedItem ? null : box(bar);
  const now = pinnedItem ? frame.now : live;
  const closed = bar._closed ?? now, open = bar._open ?? now;
  // Only the legacy live-frame path (no pinned item) re-anchors the open
  // endpoint to the live width; with a pinned item the open box is fixed
  // for the flight, so it stays put.
  const openLive = frame?.live && !pinnedItem
    ? { ...open, w: Math.max(1, live.w) }
    : open;

  const move = ease(t);           // position, length and thickness advance together
  const curl = ease(t / 0.7);     // uncoils on the way

  const ringW = closed.w * 0.125;
  const R = closed.w / 2 - ringW / 2 - 1;
  const barW = openLive.h - 2;
  const width = lerp(ringW, barW, move);
  const L = lerp(2 * Math.PI * R, Math.max(0, openLive.w - barW), move);
  const angle = 2 * Math.PI * (1 - curl);
  const r = angle > 0.02 ? L / angle : 0;

  // The middle of the shape travels in a straight line from ring centre to bar centre.
  const cx = lerp(closed.x + closed.w / 2, openLive.x + openLive.w / 2, move) - now.x;
  const cy = lerp(closed.y + closed.h / 2, openLive.y + openLive.h / 2, move) - now.y;
  const minX = !r ? 0 : angle > 1.5 * Math.PI ? -r : angle > Math.PI ? r * Math.sin(angle) : 0;
  const maxX = !r ? L : angle > 0.5 * Math.PI ? r : r * Math.sin(angle);
  const drop = !r ? 0 : angle > Math.PI ? 2 * r : r * (1 - Math.cos(angle));
  const x0 = cx - (minX + maxX) / 2, y0 = cy - drop / 2;

  let d = `M${x0},${y0}`;
  if (!r) d += `h${L}`;
  else for (let i = 1; i <= 3; i++) {
    const a = (angle * i) / 3;
    d += `A${r},${r} 0 0 1 ${x0 + r * Math.sin(a)},${y0 + r * (1 - Math.cos(a))}`;
  }

  const track = svg.querySelector(".progress-morph-track");
  const fill = svg.querySelector(".progress-morph-fill");
  [track, fill].forEach((path) => { path.setAttribute("d", d); path.style.strokeWidth = `${width}px`; });

  // Progress is measured along the stroke, so it stays truthful at every frame.
  const p = clamp(Number(bar.dataset.progress) || 0);
  const source = bar.querySelector(".progress-bar-fill");
  const centred = source?.classList.contains("center-origin-fill");
  const visible = L + width * curl;
  const length = Math.max(0.01, Math.min(p * visible, centred ? visible / 2 : visible) - width);
  let start = 0;
  if (centred) start = source.classList.contains("negative")
    ? lerp(L - length, L / 2 - width / 2 - length, curl)
    : lerp(0, L / 2 + width / 2, curl);
  fill.style.strokeDasharray = `${length} ${2 * L + 100}`;
  fill.style.strokeDashoffset = `${-start}`;
  fill.style.opacity = p > 0 ? 1 : 0;

  item.style.setProperty("--t", t);
  item.style.setProperty("--reveal", move);
  const summary = bar.querySelector(SUMMARIES);
  if (summary) {
    if (bar._morphing) {
      // Keep the faded summary pills attached to the morphing bar rather than
      // their switched layout box, which would flash at the destination.
      summary.style.left = `${lerp(closed.x, openLive.x, move) - now.x}px`;
      summary.style.top = `${lerp(closed.y, openLive.y, move) - now.y}px`;
      summary.style.width = `${lerp(closed.w, openLive.w, move)}px`;
      summary.style.height = `${lerp(closed.h, openLive.h, move)}px`;
      summary.style.right = "auto";
      summary.style.bottom = "auto";
    } else {
      clearSummaryGeometry(bar);
    }
  }
  const scaleLabel = item.querySelector(SCALE_LABELS);
  if (scaleLabel) {
    const closedLabel = bar._labelClosed, openLabel = bar._labelOpen;
    if (closedLabel && openLabel) {
      // Position the label by its old/new visual boxes so it follows its bar
      // while the layout switches between the inline and expanded rows.
      scaleLabel.style.transform = "none";
      // Live read is safe here ONLY because a rail flight pins the item
      // (see `pinProgressItems`): inside a fixed-size item the label's
      // natural box cannot jump frame-to-frame, unlike the old unpinned
      // rail where every re-wrap teleported it. (It lags `--label-offset`
      // by one frame — smoothly, never by a layout delta.)
      const natural = boxInOwner(scaleLabel, ownerOf(bar));
      // Labels travel on a delayed/clamped factor so they don't land on
      // the still-wide coil mid-flight (friend/task labels expect this):
      // they start moving at t=0.15 and ease over the remaining 0.85.
      const labelMove = ease((t - 0.15) / 0.85);
      const labelX = lerp(closedLabel.x, openLabel.x, labelMove);
      const labelY = lerp(closedLabel.y, openLabel.y, labelMove);
      scaleLabel.style.transform = `translate(${labelX - natural.x}px, ${labelY - natural.y}px)`;
    }
    scaleLabel.style.setProperty("--label-offset", `${LABEL_REST_OFFSET * (1 - t)}rem`);
  }
  // Rail flight only: the pinned detail line (elapsed / total) must not sit
  // frozen at its open spot while the bar coils away from it, then vanish.
  // Let it follow a fraction of the shape centre's travel (down toward the
  // re-forming ring on close, up into place on open) and — on the way back —
  // fade out a little quicker than the base CSS curve, so it drifts off
  // with the coil instead of blinking out from a standstill. At t=1 the
  // offset is exactly 0 and the opacity exactly 1, so the settle-time unpin
  // still lands on the identical spot (no end snap).
  if (pinnedItem && bar._detailOpen) {
    const detail = item.querySelector?.(".time-scale-progress-expanded");
    if (detail?.style) {
      const shapeCentreY = now.y + cy;
      const openCentreY = openLive.y + openLive.h / 2;
      const followY = bar._detailOpen.y + (shapeCentreY - openCentreY) * 0.45;
      detail.style.top = `${followY}px`;
      detail.style.opacity = bar._targetT === 0
        ? `${clamp((t - 0.75) * 4)}`
        : `${clamp((t - 0.65) * 3)}`;
    }
  }
  const label = bar.querySelector(".progress-indicator-value");
  if (label) {
    const circleSize = parseFloat(getComputedStyle(bar).getPropertyValue("--circle-size"));
    const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const configuredDiameter = circleSize * rootFontSize;
    const diameter = bar._closed
      ? Math.min(bar._closed.w, bar._closed.h, configuredDiameter)
      : configuredDiameter || Math.min(now.w, now.h);
    if (Number.isFinite(diameter) && diameter > 0) fitIndicatorLabel(label, diameter);
    // Pinned item: centre against the pinned frame origin/size (`now`),
    // not the live box — the live box moves as the rail reflows and the
    // % label teleported with every re-wrap.
    // On the way BACK (t→0) the label must stay centred on the RE-FORMING
    // ring the whole way: anchored at t<0.25 only, it vanished from the
    // frame the moment the bar passed t=0.25 and teleported back onto the
    // ring box at the end. Anchor it whenever the ring is the destination
    // (a flight heading back to t=0, recorded by `run()`) or still early.
    const ringAhead = t <= 0.25 || bar._targetT === 0;
    label.style.transform = (t < 0.25 || ringAhead)
      ? `translate(${cx - now.w / 2}px, ${cy - now.h / 2}px)` : "";
  }
}

const observer = typeof ResizeObserver === "function"
  ? new ResizeObserver((entries) => entries.forEach(({ target }) => {
    // During a rail flight the width animation resizes every bar every
    // frame. A settled sibling (or one between its stagger delays) has no
    // rAF loop, so this observer used to redraw it here — with `_t` still
    // at an endpoint but `_closed`/`_open` captured in the OLD layout, so
    // it painted at the wrong spot until the next frame's draw corrected
    // it: a visible one-frame teleport, repeated as the rail re-wrapped.
    // Skip bars that are part of ANY running morph (`_morphing` covers the
    // animating ones; `_railFlight` covers the pinned / not-yet-started
    // ones) — their own rAF loop (or the settle-time redraw after the
    // flight) paints them correctly, in one coordinate system.
    if (target._frame || target._morphing || target._railFlight) return;
    draw(target);
  }))
  : { observe() {}, unobserve() {}, disconnect() {} };

function run(bar, target, delay, timeMs = null) {
  cancelAnimationFrame(bar._frame);
  const from = bar._t ?? target;
  const time = reduced() ? 0 : Math.max(0, timeMs ?? duration()) * Math.abs(target - from);
  const begin = performance.now() + (time ? delay : 0);
  bar._morphing = true;
  bar._targetT = target;
  return new Promise((done) => {
    const step = (now) => {
      if (!bar.isConnected) {
        bar._morphing = false;
        clearSummaryGeometry(bar);
        return done();
      }
      const k = time ? clamp((now - begin) / time) : 1;
      bar._t = lerp(from, target, k);
      // A zero-length flight (already at target, or reduced motion) must
      // finish inline: scheduling another rAF for a flight that is somehow
      // already at k<1 would busy-loop. k<1 here means real time remains.
      bar._frame = k < 1 ? requestAnimationFrame(step) : 0;
      draw(bar);
      if (k === 1) {
        bar._morphing = false;
        settleScaleLabel(bar, target >= 0.5);
        done();
      }
    };
    step(performance.now());
  });
}

const shellOf = (group) => group.matches(".task-progress-list")
  ? group.closest(".task-title-row") || group.closest(".friend-task") || group
  : group.matches(".time-scale-progress-section")
    ? group.closest(".time-scale") || group
    : group;
const groupKey = (group) => {
  const friendTaskKey = group.dataset.friendTaskKey;
  if (friendTaskKey) return friendTaskKey;
  const task = group.querySelector(".task-progress-row")?.dataset.taskId;
  if (task) return taskProgressGroupKey(task);
  const scale = group.closest(".time-scale")?.dataset.scaleId;
  return scale ? timeScaleProgressGroupKey(scale) : null;
};
const isOpen = (group) => group.classList.contains("hover-expanded") || !!group.querySelector(".expanded");

export function setGroup(group, open, hover = false) {
  const key = groupKey(group);
  if (!key) return;
  expandedProgressGroups[open ? "add" : "delete"](key);
  hoverOnlyProgressGroups[open && hover ? "add" : "delete"](key);
  group.classList.toggle("hover-expanded", open && hover);
  group.querySelectorAll(ITEMS).forEach((item) => {
    item.classList.toggle("expanded", open && !hover);
    item.setAttribute("aria-expanded", open);
    item.querySelector(".task-progress-details, .time-scale-progress-expanded")?.setAttribute("aria-hidden", !open);
    item.querySelector(".progress-indicator-value")?.setAttribute("aria-hidden", open);
  });
}

function markMorphing(groups) {
  groups.forEach((group) => {
    group._morphCount = (group._morphCount || 0) + 1;
    group.classList.add("morphing");
  });
  return () => groups.forEach((group) => {
    group._morphCount = Math.max(0, (group._morphCount || 0) - 1);
    if (!group._morphCount) group.classList.remove("morphing");
  });
}

// Mobile (<=768px), time-scale groups only: an ANIMATED variant of the
// desktop rail's pinned flight. The generic morph measures ring boxes,
// flips the card to the stacked-bar layout, then animates the card height
// underneath bars that are still re-reading live layout every frame --
// the "weird layout before it animates" glitch. So, like `morphRail`, we
// measure BOTH settled endpoint layouts up front (synchronously, no paint
// in between), pin the items/bars at their expanded boxes, and let
// `run()` fly the coil between the captured boxes while the card height
// animates on the same clock. On mobile the card WIDTH never changes
// (full-width stack either way), so there is no rail-width animation --
// the card's height is the only frame clock. Pins release only at settle,
// when the live layout has reached the destination boxes. The first
// implementation of this simply snapped `bar._t` to its endpoint (no
// flight at all); this restores the animation without the measuring
// glitch. Task/friend groups are untouched: they keep the generic morph.
// Mobile (<=768px) time scales intentionally use the generic morph
// below -- the same measured-box coil flight (with the shell height
// animation and staggered run()) that predates the desktop rail, so
// the mobile animation matches that behaviour exactly. The mobile CSS
// in style.css only supplies the settled ring/bar boxes. Desktop rail
// groups are diverted to morphRail in attach/toggles, never here.

function morph(groups, mutate, initialLayout = null) {
  const shells = groups.map(shellOf);
  const heights = initialLayout?.heights || shells.map((s) => s.getBoundingClientRect().height);
  shells.forEach((s) => s._resize?.cancel());
  const doneMorphing = markMorphing(groups);
  const bars = groups.flatMap((g) => [...g.querySelectorAll(BARS)]);
  bars.forEach((bar) => {
    if (!bar._frame && bar.offsetWidth) {
      const open = bar._t >= 0.5;
      bar[open ? "_open" : "_closed"] = initialLayout?.boxes?.get(bar) || box(bar);
      captureScaleLabel(bar, open);
    }
  });
  mutate();
  const afterHeights = shells.map((shell) => shell.getBoundingClientRect().height);
  // Capture final bar positions before the shell height animation starts so
  // the target boxes reflect the settled layout, not the first keyframe.
  const groupTargets = groups.map((group) => {
    const open = isOpen(group);
    const list = [...group.querySelectorAll(BARS)].filter((bar) => bar.offsetWidth);
    list.forEach((bar) => {
      bar[open ? "_open" : "_closed"] = box(bar);
      captureScaleLabel(bar, open);
    });
    return list;
  });
  shells.forEach((shell, i) => {
    const after = afterHeights[i];
    if (!reduced() && Math.abs(after - heights[i]) > 0.5) {
      shell._resize = shell.animate({ height: [`${heights[i]}px`, `${after}px`] },
        { duration: duration(), easing: "cubic-bezier(.3,0,.2,1)" });
    }
  });
  return Promise.all(groups.flatMap((group, index) => {
    const open = isOpen(group);
    const list = groupTargets[index];
    return list.map((bar, i) => run(bar, open ? 1 : 0, STAGGER * (open ? i : list.length - 1 - i)));
  })).finally(doneMorphing);
}

export function updateProgressIndicator(bar, percentage, color, labelText = null) {
  const progress = clamp((Number(percentage) || 0) / 100);
  bar.dataset.progress = progress;
  if (color) bar.style.setProperty("--progress-color", color);
  const label = bar.querySelector(".progress-indicator-value");
  if (label) label.textContent = labelText ?? `${Math.max(0, Math.round(Number(percentage) || 0))}%`;
  // Remember the uncapped value so re-attaching (which only has the capped
  // data-progress) can restore the true label instead of clamping to 100%.
  if (Number.isFinite(Number(percentage)) && Number(percentage) > 0) {
    bar.dataset.indicatorPercent = Number(percentage);
  } else {
    delete bar.dataset.indicatorPercent;
  }
  if (labelText != null) {
    bar.dataset.indicatorLabel = labelText;
  } else {
    delete bar.dataset.indicatorLabel;
  }
  draw(bar);
}

export function attachProgressHover(container, groupSelector, rootSelector) {
  container.querySelectorAll(groupSelector).forEach((group) => {
    group.querySelectorAll(BARS).forEach((bar) => {
      bar._t = isOpen(group) ? 1 : 0;
      observer.observe(bar);
      const source = bar.querySelector(".progress-bar-fill");
      let color = "";
      try {
        color = source ? getComputedStyle(source).backgroundColor : "";
      } catch {
        color = "";
      }
      const uncapped = Number(bar.dataset.indicatorPercent);
      const restorePercent = Number.isFinite(uncapped) && uncapped > 0
        ? uncapped
        : bar.dataset.progress * 100;
      const restoreLabel = bar.dataset.indicatorLabel || null;
      updateProgressIndicator(bar, restorePercent, color, restoreLabel);
    });
    // Rail groups get the per-card hover (`railCardHover`): the generic
    // group hover + `morph()` path below would re-wrap fighting the rail
    // width animation. The rail-specific open/close lives in `morphRail`.
    // Phone widths keep the pre-rail behaviour: the generic hover/click
    // morph below (tap a ring to expand it), never the desktop flight.
    if (isRailGroup(group) && !mobileExpanded()) {
      railCardHover(container, group);
      return;
    }
    const root = (rootSelector && group.closest(rootSelector)) || group;
    const doc = group.ownerDocument || (typeof document !== "undefined" ? document : null);
    let openTimer, closeTimer = 0, hoverOpened = false, hoverRect = null, pointer = null, moveListener = null;
    const contains = (rect, point) => !!rect && !!point &&
      point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
    const setPointer = (e) => {
      if (Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY)) {
        pointer = { x: e.clientX, y: e.clientY };
      }
    };
    const stillHovering = () =>
      contains(group.getBoundingClientRect(), pointer) ||
      (root !== group && contains(root.getBoundingClientRect(), pointer)) ||
      contains(hoverRect, pointer);
    const cancelClose = () => {
      clearTimeout(closeTimer);
      closeTimer = 0;
    };
    const clearMoveListener = () => {
      if (moveListener && doc?.removeEventListener) doc.removeEventListener("pointermove", moveListener);
      moveListener = null;
    };
    const closeHover = () => {
      cancelClose();
      clearMoveListener();
      hoverRect = null;
      if (hoverOpened && isOpen(group)) {
        hoverOpened = false;
        morph([group], () => setGroup(group, false));
      }
    };
    const scheduleClose = (delay = 350) => {
      if (closeTimer) return;
      closeTimer = setTimeout(() => {
        closeTimer = 0;
        if (!hoverOpened || !isOpen(group)) return;
        if (stillHovering()) return;
        closeHover();
      }, delay);
    };
    const onPointerMove = (e) => {
      if (!group.isConnected) {
        clearMoveListener();
        return;
      }
      setPointer(e);
      if (!hoverOpened || !isOpen(group)) {
        clearMoveListener();
        return;
      }
      if (stillHovering()) cancelClose();
      else scheduleClose();
    };
    group.addEventListener("click", () => {
      hoverOpened = false;
      hoverRect = null;
      cancelClose();
      clearMoveListener();
    });
    group.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      setPointer(e);
      if (!isOpen(group)) hoverRect = group.getBoundingClientRect();
      cancelClose();
      clearTimeout(openTimer);
      openTimer = setTimeout(() => {
        if (!isOpen(group)) {
          // Hover uses the exact same expanded state as a click.
          if (!hoverRect) hoverRect = group.getBoundingClientRect();
          hoverOpened = true;
          if (doc?.addEventListener && !moveListener) {
            moveListener = onPointerMove;
            doc.addEventListener("pointermove", moveListener);
          }
          morph([group], () => setGroup(group, true));
        }
      }, 800);
    });
    group.addEventListener("pointerleave", (e) => {
      setPointer(e);
      clearTimeout(openTimer);
      if (!isOpen(group)) hoverRect = null;
    });
    root.addEventListener("pointerenter", (e) => {
      setPointer(e);
      cancelClose();
    });
    root.addEventListener("pointerleave", (e) => {
      setPointer(e);
      scheduleClose();
    });
  });
}

let version = 0;
export function setAllProgressItemsExpanded(expanded, update = () => {}) {
  const current = ++version;
  update();
  const details = [...document.querySelectorAll(".detail")];
  // Desktop rail cards are hover-only: "Show Details" must never expand
  // their circle indicators (hovering is what opens them). Those groups
  // are excluded from the morph entirely -- the detail blocks themselves
  // still show/hide below, so the Pace circles appear/disappear in place.
  // Phone widths have no rail, so mobile groups keep the generic morph.
  const groups = [...document.querySelectorAll(GROUPS)].filter(
    (group) => !group.closest("#focused-task-root") && !(isRailGroup(group) && railActive(group)),
  );
  details.forEach((item) => {
    item.getAnimations().forEach((animation) => animation.cancel());
    restoreDetailOverlay(item);
  });
  if (expanded) {
    details.forEach((item) => { item.style.display = "grid"; });
    morph(groups, () => groups.forEach((g) => setGroup(g, true)));
    return;
  }

  const visibleDetails = details.filter((item) => getComputedStyle(item).display !== "none");
  if (reduced() || !visibleDetails.length || !fadeDuration()) {
    details.forEach((item) => { item.style.display = "none"; });
    morph(groups, () => groups.forEach((g) => setGroup(g, false)));
    return;
  }

  const shells = groups.map(shellOf);
  const initialLayout = {
    heights: shells.map((shell) => shell.getBoundingClientRect().height),
    boxes: new Map(groups.flatMap((group) =>
      [...group.querySelectorAll(BARS)]
        .filter((bar) => bar.offsetWidth)
        .map((bar) => [bar, box(bar)])
    ))
  };
  visibleDetails.forEach(pinDetailOverlay);
  const fades = visibleDetails.map((item) =>
    item.animate({ opacity: [1, 0] }, { duration: fadeDuration(), easing: "ease", fill: "forwards" })
  );
  const collapse = morph(groups, () => groups.forEach((g) => setGroup(g, false)), initialLayout);
  Promise.all([
    ...fades.map((animation) => animation.finished.catch(() => {})),
    collapse
  ]).then(() => {
    if (current !== version) return;
    visibleDetails.forEach((item) => {
      restoreDetailOverlay(item);
      item.style.display = "none";
    });
  });
}

export function toggleProgressGroup(button) {
  const group = button?.parentElement;
  if (!group) return;
  if (group.closest?.("#focused-task-root")) return;
  // Desktop rail cards are HOVER-only: pressing a mini ring must not expand
  // or collapse the card (hovering it is what opens/closes it). Returning
  // here keeps the click from reaching `morphItem`/`setGroup` at all.
  // On phone widths there is no rail (pre-last-commit look), so taps fall
  // through to the plain group morph exactly as before the redesign.
  if (isRailGroup(group) && railActive(group)) return;
  morph([group], () => setGroup(group, !isOpen(group)));
}

if (typeof window !== "undefined") {
  window.toggleProgressGroup = toggleProgressGroup;
}

export function flyProgress(group, cardBoxes, cardOpen, opening, time) {
  return Promise.all([...group.querySelectorAll(BARS)].map((bar) => {
    const item = bar.closest(ITEMS);
    const card = item ? cardBoxes.get(item.dataset.scaleId) : null;
    if (!card) return Promise.resolve();

    bar._flyDone?.();
    cancelAnimationFrame(bar._frame);
    bar._frame = 0;
    const full = box(bar);
    const begin = performance.now();
    return new Promise((done) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        cancelAnimationFrame(bar._frame);
        bar._frame = 0;
        if (bar._flyDone === finish) delete bar._flyDone;
        if (opening) {
          delete bar._open;
          delete bar._closed;
        }
        done();
      };
      bar._flyDone = finish;

      const step = (now) => {
        if (!bar.isConnected) return finish();
        const k = time ? clamp((now - begin) / time) : 1;
        const q = opening ? k : 1 - k;
        if (cardOpen) {
          const m = ease(q);
          bar._t = 1;
          bar._open = Object.fromEntries(["x", "y", "w", "h"].map((property) => [
            property,
            lerp(card[property], full[property], m)
          ]));
        } else {
          bar._t = q;
          bar._closed = card;
          bar._open = full;
        }
        draw(bar);
        if (k < 1) {
          bar._frame = requestAnimationFrame(step);
          return;
        }
        bar._frame = 0;
        finish();
      };
      step(begin);
    });
  }));
}

// ---------------------------------------------------------------------------
// Left rail (`#root-time-scales`): per-card hover expansion.
// The collapsed rail is a slim vertical stack (`6.5rem`); hovering a card
// grows the rail to that card's expanded width and turns its rings into
// bars on ONE shared hover clock, with every piece pinned at its
// destination box (see `morphRail`) so nothing reads live layout mid-flight.
// ---------------------------------------------------------------------------

const RAIL_SELECTOR = "#root-time-scales";
const railCardOf = (group) => group.closest("[data-scale-id]") || group.closest(".time-scale") || group;
const isRailGroup = (group) => !!group?.closest?.(RAIL_SELECTOR);
// A group counts as "rail" only in the desktop rail layout; the mobile
// media query neutralises every rail rule, so hover/click there falls back
// to the plain morph.
const railActive = (group) => {
  if (!isRailGroup(group)) return false;
  try { return !matchMedia("(max-width: 768px)").matches; } catch { return true; }
};
// At the mobile breakpoint the scales are not a hover rail at all: they
// render as a plain stacked panel (collapsed rings, tap-to-expand via
// the generic morph). `mobileExpanded()` is the single gate: attach and
// toggles consult it to skip the desktop rail flight on phones.
const mobileExpanded = () => {
  try { return matchMedia("(max-width: 768px)").matches; } catch { return false; }
};

const HEADER_PIECES = ".time-scale-header > h3, .time-scale-header > .time-scale-period, .time-scale-header > .streak-badge, .time-scale-header > .stats-icon, .time-scale-header > .edit-icon";

function flyEls(card) {
  return card ? [...card.querySelectorAll(HEADER_PIECES)] : [];
}

function flyBoxes(card) {
  const boxes = new Map();
  const cardRect = card?.getBoundingClientRect?.();
  if (!cardRect) return boxes;
  flyEls(card).forEach((el) => {
    if (el.offsetWidth === 0 && el.offsetHeight === 0) return;
    const r = el.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return;
    // The streak badge carries an inline `scale(0.75)`, so its bounding
    // rect is ALREADY the scaled visual size. The unscaled layout size is
    // what the pin must use (the pin re-applies the scale itself) — taking
    // the rect size AND applying the scale shrank the flame to ~56% during
    // the flight, snapping back to normal at settle.
    let scale = 1;
    if (el.classList.contains("streak-badge")) {
      const m = getComputedStyle(el).transform;
      const match = m && m.startsWith("matrix(") ? m.match(/matrix\(([-\d.e]+),/)?.[1] : null;
      const parsed = match ? Number(match) : 1;
      if (Number.isFinite(parsed) && parsed > 0 && parsed !== 1) scale = parsed;
    }
    boxes.set(el, {
      left: r.left - cardRect.left,
      top: r.top - cardRect.top,
      width: scale !== 1 ? r.width / scale : r.width,
      height: scale !== 1 ? r.height / scale : r.height,
      scale,
    });
  });
  return boxes;
}

const FLY_PIN_PROPS = ["position", "left", "top", "width", "height", "z-index", "transform", "opacity", "pointer-events"];

function flyPinEl(el, dest) {
  if (!el._flyPin) {
    el._flyPin = FLY_PIN_PROPS.map((property) => [
      el.style.getPropertyValue(property),
      el.style.getPropertyPriority(property),
    ]);
  }
  el._lastFlyAnim?.cancel();
  el._lastFlyAnim = null;
  el.style.position = "absolute";
  el.style.left = `${dest.left}px`;
  el.style.top = `${dest.top}px`;
  el.style.width = `${dest.width}px`;
  el.style.height = `${dest.height}px`;
  el.style.zIndex = "3";
  el.style.opacity = "1";
  // The streak badge carries an inline `scale(0.75)`; fold that scale into
  // the flight transform instead of fighting it, others go untransformed.
  el.style.transform = dest.scale && dest.scale !== 1 ? `scale(${dest.scale})` : "";
  el.style.transformOrigin = "left top";
  el.style.pointerEvents = "none";
}

function flyUnpin(el) {
  el._lastFlyAnim?.cancel();
  el._lastFlyAnim = null;
  if (!el._flyPin) return;
  const saved = el._flyPin;
  el._flyPin = null;
  FLY_PIN_PROPS.forEach((property) => el.style.removeProperty(property));
  el.style.removeProperty("transform-origin");
  saved.forEach(([value, priority], i) => {
    if (value) el.style.setProperty(FLY_PIN_PROPS[i], value, priority);
  });
}

function flyAnchorCard(card) {
  if (!card || card._flyCardPos !== undefined) return;
  card._flyCardPos = card.style?.getPropertyValue("position") || "";
  card.style?.setProperty("position", "relative");
}

function flyUnpinAll(card) {
  flyEls(card).forEach(flyUnpin);
  if (card?._flyCardPos !== undefined) {
    const saved = card._flyCardPos;
    card._flyCardPos = undefined;
    if (saved) card.style?.setProperty("position", saved);
    else card.style?.removeProperty("position");
  }
}

// Pin every header piece at its DESTINATION box, then animate it from its
// start box (translate + the modal's scale settle, no opacity dip — the
// old 0.45 fade read as a flicker). Pieces with no destination (the
// visibility-clipped stats/edit icons while collapsed) fade in place at
// their destination instead of flying from nowhere.
function flyPinAndGo(card, fromBoxes, opening, ms) {
  const destBoxes = flyBoxes(card);
  if (!destBoxes.size) return;
  destBoxes.forEach((dest, el) => {
    const from = fromBoxes?.get(el);
    flyPinEl(el, dest);
    if (opening && !from) {
      el.style.opacity = "0";
      const fade = el.animate?.([{ opacity: 0 }, { opacity: 1 }], {
        duration: ms, delay: ms * 0.55, easing: "ease-out", fill: "backwards",
      });
      if (fade) el._lastFlyAnim = fade;
      return;
    }
    if (!from) return;
    const dx = from.left - dest.left;
    const dy = from.top - dest.top;
    if (!dx && !dy) return;
    const base = dest.scale && dest.scale !== 1 ? `scale(${dest.scale})` : "";
    const kf = [
      { transform: `translate(${dx}px, ${dy}px) ${base}`.trim() },
      { transform: `translate(${dx * 0.15}px, ${dy * 0.15}px) ${base}`.trim(), offset: 0.7 },
      { transform: base },
    ];
    // Gentle easing matched to the coil/width clock: the snappy modal curve
    // front-loaded ~85% of the travel into the first third, so the header
    // pieces "arrived" almost immediately while the bars were still moving.
    const anim = el.animate?.(kf, { duration: ms, easing: "cubic-bezier(0.45, 0, 0.3, 1)", fill: "backwards" });
    if (anim) el._lastFlyAnim = anim;
  });
}

// Pin at EXPLICIT destination boxes (used on close, whose destinations
// were captured in the collapsed layout measurement). `fromBoxes` are the
// pieces' current visual boxes; the icons that only exist expanded
// (fade-out-in-place destinations passed in `destBoxes`) fade out there.
function flyPinAt(card, destBoxes, fromBoxes, opening, ms) {
  if (!destBoxes?.size) return;
  destBoxes.forEach((dest, el) => {
    const from = fromBoxes?.get(el);
    const hasDest = !!(dest && dest.width > 1 && dest.height > 1);
    flyPinEl(el, hasDest ? dest : (from || { left: 0, top: 0, width: 0, height: 0 }));
    if (!opening && !hasDest) {
      const fade = el.animate?.(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: ms * 0.6, easing: "ease-in", fill: "forwards" },
      );
      if (fade) el._lastFlyAnim = fade;
      return;
    }
    if (!from) return;
    const dx = from.left - dest.left;
    const dy = from.top - dest.top;
    if (!dx && !dy) return;
    const base = dest.scale && dest.scale !== 1 ? `scale(${dest.scale})` : "";
    const kf = [
      { transform: `translate(${dx}px, ${dy}px) ${base}`.trim() },
      { transform: `translate(${dx * 0.15}px, ${dy * 0.15}px) ${base}`.trim(), offset: 0.7 },
      { transform: base },
    ];
    const anim = el.animate?.(kf, { duration: ms, easing: "cubic-bezier(0.45, 0, 0.3, 1)", fill: "backwards" });
    if (anim) el._lastFlyAnim = anim;
  });
}

// --- Pinned progress rows ---------------------------------------------------
// `draw()` interpolates between CAPTURED boxes, but `live = box(bar)` is
// re-read from the live layout every frame — and during a rail morph the
// rail width animates, so every row's live box slides/re-wraps under the
// captured endpoints. The label transform, the % label and the summary
// pills all subtract that moving box, so they (and the coil, via `cx`/`cy`)
// teleported a few times as the width crossed each re-wrap threshold.
//
// Fix: pin each progress ITEM (`bar.closest(ITEMS)`) itself for the flight,
// exactly like the header pieces — absolutely positioned at its expanded
// (open) destination box with an explicit width/height, so its layout box
// is FIXED from the first frame to the last. `draw()` then runs entirely in
// pinned coordinates (`_morphFrame.pinnedItem`), and the only remaining
// motion is the coil's own interpolation. The pins are released at settle,
// when the live layout has reached the destination boxes.
const ITEM_PIN_PROPS = ["position", "left", "top", "width", "height", "z-index"];

function pinProgressItems(card, group, openDest) {
  const items = [...group.querySelectorAll(ITEMS)];
  const pinned = [];
  items.forEach((item) => {
    const bar = item.querySelector(BARS);
    if (!bar) return;
    const dest = openDest?.get(bar) || box(item);
    if (!dest || dest.w < 2 || dest.h < 2) return;
    if (!item._itemPin) {
      item._itemPin = ITEM_PIN_PROPS.map((property) => [
        item.style.getPropertyValue(property),
        item.style.getPropertyPriority(property),
      ]);
    }
    item.style.position = "absolute";
    item.style.left = `${dest.x}px`;
    item.style.top = `${dest.y}px`;
    item.style.width = `${dest.w}px`;
    item.style.height = `${dest.h}px`;
    item.style.zIndex = "2";
    pinned.push(item);
  });
  return pinned;
}

function unpinProgressItems(group) {
  group.querySelectorAll(ITEMS).forEach((item) => {
    if (!item._itemPin) return;
    item._itemPin = null;
    ITEM_PIN_PROPS.forEach((property) => item.style?.removeProperty(property));
  });
}

// --- Pin each BAR at its flight box ---------------------------------------
// `draw()` computes the coil path in pinned-item coordinates, but the path
// is painted inside the bar's SVG, whose SIZE follows the LIVE bar box. On
// close the bar's live box snaps to the centered 32px ring the moment the
// layout flips to collapsed, so the pinned wide path rendered outside the
// rail was clipped away — the bars visually vanished, then "spawned back"
// at the settle redraw that repainted them in the live box. Pinning the bar
// itself absolutely at its recorded box (relative to the pinned item) fixes
// the SVG viewBox for the whole flight: the coil then uncoils exactly as
// drawn, and the release lands on the settled live box. The bar's grid row
// is fixed-height, so removing it from flow does not shift its siblings.
const BAR_PIN_PROPS = ["position", "left", "top", "width", "height", "z-index"];

function pinProgressBars(group) {
  group.querySelectorAll(BARS).forEach((bar) => {
    const frame = bar._morphFrame;
    if (!frame?.pinnedItem || !frame.now) return;
    if (!bar._barPin) {
      bar._barPin = BAR_PIN_PROPS.map((property) => [
        bar.style.getPropertyValue(property),
        bar.style.getPropertyPriority(property),
      ]);
    }
    bar.style.position = "absolute";
    // The bar's containing block in the pinned layout is the ITEM itself
    // (it is absolutely positioned; the inner content span is static), so
    // `left/top` are exactly `frame.now` (bar box relative to the item).
    bar.style.left = `${frame.now.x}px`;
    bar.style.top = `${frame.now.y}px`;
    bar.style.width = `${frame.now.w}px`;
    bar.style.height = `${frame.now.h}px`;
    bar.style.zIndex = "1";
  });
}

function unpinProgressBars(group) {
  group.querySelectorAll(BARS).forEach((bar) => {
    if (!bar._barPin) return;
    const saved = bar._barPin;
    bar._barPin = null;
    BAR_PIN_PROPS.forEach((property) => bar.style?.removeProperty(property));
    saved.forEach(([value, priority], i) => {
      if (value) bar.style.setProperty(BAR_PIN_PROPS[i], value, priority);
    });
  });
}

// --- Pin each expanded detail line at its open box --------------------------
// The elapsed/total text (`.time-scale-progress-expanded`) is the third row
// of the item's content grid. Pinning the BAR absolutely takes it out of that
// grid's flow, so the detail auto-placed into the bar's row — riding ~22px
// too high (overlapping the bar) for the whole flight, then snapping down to
// its row when the pins released at settle. Pin the detail itself at its
// expanded box (relative to the pinned item, its containing block) for the
// flight: it stays exactly under the bar, fading via `--t` as designed, and
// the release at settle lands on the identical spot.
const DETAIL_PIN_PROPS = ["position", "left", "top", "width", "height", "z-index", "overflow", "opacity"];

function pinProgressDetails(group) {
  group.querySelectorAll(BARS).forEach((bar) => {
    const dest = bar._detailOpen;
    if (!dest) return;
    const detail = bar.closest?.(ITEMS)?.querySelector?.(".time-scale-progress-expanded");
    if (!detail?.style) return;
    if (!detail._detailPin) {
      detail._detailPin = DETAIL_PIN_PROPS.map((property) => [
        detail.style.getPropertyValue?.(property) ?? "",
        detail.style.getPropertyPriority?.(property) ?? "",
      ]);
    }
    detail.style.position = "absolute";
    detail.style.left = `${dest.x}px`;
    detail.style.top = `${dest.y}px`;
    detail.style.width = `${dest.w}px`;
    detail.style.height = `${dest.h}px`;
    detail.style.zIndex = "1";
    detail.style.overflow = "visible";
  });
}

function unpinProgressDetails(group) {
  group.querySelectorAll(BARS).forEach((bar) => {
    const detail = bar.closest?.(ITEMS)?.querySelector?.(".time-scale-progress-expanded");
    if (!detail?._detailPin) return;
    const saved = detail._detailPin;
    detail._detailPin = null;
    DETAIL_PIN_PROPS.forEach((property) => detail.style?.removeProperty?.(property));
    saved.forEach(([value, priority], i) => {
      if (value) detail.style.setProperty?.(DETAIL_PIN_PROPS[i], value, priority);
    });
  });
}

// --- Card-width clock (close only) ------------------------------------------
// On close the layout flips to collapsed synchronously, so
// `div.time-scale`'s own box jumps straight to its collapsed width in the
// first frame (+0ms) — while the rail container is still animating wide→
// narrow over ~880ms and the contents finish coiling around ~740ms. The
// frame, container and contents were on three different clocks. Fix: pin
// the CARD itself (inline `width` = its current animated width) and drive
// THAT with the same WAAPI delay/duration/easing as the rail, so card and
// container shrink together, slower/later than the coil. The inline width
// keeps `align-self: stretch` from re-widening it as the rail narrows
// (a fixed width resolves against the containing block normally). At
// settle the pin/anims are cancelled and the collapsed width committed
// (see the close settle path) — the released box equals the end value, so
// nothing snaps.
function pinRailCardWidth(card, fromWidth) {
  if (!card?.style || !(fromWidth > 0.5)) return;
  card._cardWidthPin = true;
  card.style.width = `${fromWidth}px`;
}

function unpinRailCardWidth(card) {
  if (!card?._cardWidthPin) return;
  card._cardWidthPin = null;
  try { card._cardWidthAnim?.cancel?.(); } catch { /* already gone */ }
  card._cardWidthAnim = null;
  card.style?.removeProperty?.("width");
}

function forceRailWidth(rail, width) {
  if (!rail?.style) return;
  rail.style.transition = "none";
  rail.style.width = `${width}px`;
  void rail.offsetWidth;
  rail.style.transition = "";
}

// Animate the rail width with WAAPI on the shared hover clock; resolves
// when the animation finishes (or immediately if it can't run). `.cancel()`
// on the returned promise aborts it WITHOUT resolving early — the close
// settle path cancels and then commits the final width itself.
function animateRailWidth(rail, from, to, ms, delay = 0, slot = "railWidth") {
  let settled = false;
  let animation = null;
  let finish;
  const promise = new Promise((resolve) => {
    finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    if (!reduced() && rail?.animate && Math.abs(to - from) > 0.5) {
      // Supersede any previous width flight (e.g. a hover-close that already
      // finished): with fill:"both" its end value would keep overriding the
      // inline width forever — including the inline width `morphRail` sets
      // to measure the expanded card on the NEXT open, which then measured
      // the collapsed width and targeted it (rail settled ~96px, squashed).
      const prevKey = slot === "cardWidth" ? "_cardWidthAnim" : "_railWidthAnim";
      try { rail[prevKey]?.cancel?.(); } catch { /* already gone */ }
      animation = rail.animate(
        [{ width: `${from}px` }, { width: `${to}px` }],
        // fill:"both": with "backwards" alone the WAAPI width reverts to the
        // inline (start) width the instant the flight ends — between that
        // tick and the settle handler committing the end width inline, the
        // rail visibly collapsed back to the start width for a beat. Holding
        // the end value bridges that gap; the close settle cancels it (see
        // `widthDone.cancel`) before committing its own width.
        // Easing matched to the COIL's own progress (linear-ish with an
        // ease-out tail), NOT the snappy modal curve: with the modal curve
        // the rail covered ~90% of its width in the first third of the
        // flight while the coil was still wide, so the pinned bar was
        // clipped by the rail's overflow-x for most of the close.
        { duration: ms, delay, easing: "cubic-bezier(0.45, 0, 0.3, 1)", fill: "both" },
      );
      animation.finished?.then(finish, finish);
      rail[slot === "cardWidth" ? "_cardWidthAnim" : "_railWidthAnim"] = animation;
    } else {
      finish();
    }
  });
  promise.cancel = () => {
    // Cancel even after `finished` resolved this promise: with fill:"both"
    // the finished animation still holds its end value over the inline
    // style (`width` and `getBoundingClientRect` report the animation's
    // value, not the inline one) until it is removed — the settle handler
    // calls this BEFORE committing its own width. Clearing the registry
    // entry only when it still points at THIS animation keeps a newer
    // flight's animation from being cancelled by a stale settle.
    try { animation?.cancel(); } catch { /* already gone */ }
    const key = slot === "cardWidth" ? "_cardWidthAnim" : "_railWidthAnim";
    if (animation && rail?.[key] === animation) rail[key] = null;
    finish();
  };
  return promise;
}

// The expanded rail width = the card's natural expanded width (measured
// with the expanded layout applied, the rail stretched to its default
// expanded width so the card can lay out at full size) + the rail's own
// extras (border/scrollbar) that `clientWidth` excludes.
function measureExpandedCardWidth(card, rail) {
  const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const fallback = rootFontSize * 19;
  if (!card || !rail) return fallback;
  const wasExpanded = card.classList.contains("rail-card-expanded");
  const wasActive = rail.classList.contains("rail-card-active");
  const prevWidthVar = rail.style.getPropertyValue("--rail-active-width");
  const prevRailWidth = rail.style.width;
  const prevRailTransition = rail.style.transition;
  try {
    card.classList.add("rail-card-expanded");
    rail.classList.add("rail-card-active");
    rail.classList.add("rail-open");
    // The rail's CSS transitions `width`, so reading the card's rect right
    // after the class flip returns the width at the START of the transition
    // (still collapsed) — the genuine expanded width was never measured and
    // the rail animated to ~its collapsed width. Suspend the transition,
    // force the expanded width inline, reflow, THEN measure.
    rail.style.transition = "none";
    rail.style.width = "var(--rail-expanded, 19rem)";
    void rail.offsetWidth;
    const cardWidth = card.getBoundingClientRect?.().width || 0;
    return cardWidth > 0 ? cardWidth : fallback;
  } finally {
    if (!wasExpanded) card.classList.remove("rail-card-expanded");
    if (!wasActive) rail.classList.remove("rail-card-active");
    rail.classList.remove("rail-open");
    if (prevWidthVar) rail.style.setProperty("--rail-active-width", prevWidthVar);
    else rail.style.removeProperty("--rail-active-width");
    rail.style.width = prevRailWidth;
    rail.style.transition = prevRailTransition;
  }
}

function closeOtherRailCards(exceptGroup) {
  const rail = exceptGroup?.closest?.(RAIL_SELECTOR);
  if (!rail) return;
  rail.querySelectorAll(".time-scale-progress-section").forEach((other) => {
    if (other === exceptGroup) return;
    if (other.classList.contains("hover-expanded") || other.querySelector(".expanded")) {
      morphRail(other, false);
    }
  });
}

// Wheel-safe scrolling aside, the rail hover is bound to the whole CARD:
// entering the card opens it, leaving the card (or moving to another card)
// closes it after a short grace delay. The card rect check in
// `stillHovering` matters because expanding moves the group — a pointer
// that entered over the collapsed stack must be able to stay inside the
// expanded card without the close firing.
function railCardHover(container, group) {
  const card = railCardOf(group);
  const rail = group.closest?.(RAIL_SELECTOR) || card;
  const doc = group.ownerDocument || (typeof document !== "undefined" ? document : null);
  let openTimer = null;
  let closeTimer = 0;
  let moveListener = null;
  let pointer = null;
  let hoverRect = null;

  const contains = (rect, point) => !!rect && !!point &&
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
  const setPointer = (e) => {
    if (Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY)) {
      pointer = { x: e.clientX, y: e.clientY, buttons: e.buttons || 0 };
    }
  };
  const stillHovering = () =>
    contains(card.getBoundingClientRect?.(), pointer) ||
    contains(hoverRect, pointer);
  const cancelClose = () => { clearTimeout(closeTimer); closeTimer = 0; };
  const clearMoveListener = () => {
    if (moveListener && doc?.removeEventListener) doc.removeEventListener("pointermove", moveListener);
    moveListener = null;
  };
  const closeHover = () => {
    cancelClose();
    clearMoveListener();
    hoverRect = null;
    if (isOpen(group) && hoverOnlyProgressGroups.has(groupKey(group))) {
      morphRail(group, false, true);
    }
  };
  const scheduleClose = (delay = 350) => {
    if (closeTimer) return;
    closeTimer = setTimeout(() => {
      closeTimer = 0;
      if (!isOpen(group) || !hoverOnlyProgressGroups.has(groupKey(group))) return;
      if (stillHovering()) return;
      closeHover();
    }, delay);
  };
  const onPointerMove = (e) => {
    if (!group.isConnected) { clearMoveListener(); return; }
    setPointer(e);
    if (!isOpen(group)) { clearMoveListener(); return; }
    if (stillHovering()) cancelClose();
    else scheduleClose();
  };

  card.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "touch") return;
    // On narrow screens the scales are a permanently expanded stack, not
    // a hover rail: a synthesized mouse hover from a tap must never run
    // the desktop rail flight (it pins cards wide, then settles them
    // back, shifting the stack and hiding the header icons).
    if (mobileExpanded()) return;
    // A press (pointerdown) must not count as hover: if the pointer is
    // already down when it enters, do not open. Hover opens only on a
    // genuine enter with no button pressed, and the open timer below
    // re-checks `e.buttons` before firing.
    if (e.buttons) return;
    setPointer(e);
    if (!isOpen(group)) hoverRect = card.getBoundingClientRect?.() || null;
    cancelClose();
    // Hover opens immediately (no dwell delay) so the sidebar answers
    // the pointer the way the task-open flight does; the 520ms morph
    // itself is the smoothing, and reversing on leave is handled by
    // the close grace timer below. A press already checked above
    // (e.buttons on enter), so opening synchronously is safe.
    if (isOpen(group)) return;
    if (!hoverRect) hoverRect = card.getBoundingClientRect?.() || null;
    if (doc?.addEventListener && !moveListener) {
      moveListener = onPointerMove;
      doc.addEventListener("pointermove", moveListener);
    }
    closeOtherRailCards(group);
    morphRail(group, true, true);
  });
  card.addEventListener("pointerleave", (e) => {
    setPointer(e);
    clearTimeout(openTimer);
    if (!isOpen(group)) hoverRect = null;
    scheduleClose();
  });
  // No click handling here on purpose: pressing the card must not
  // affect hover at all (rail cards are hover-only - `toggleProgressGroup`
  // ignores rail groups, and the pointermove tracking above stays live
  // across a press, so a click can neither pin the card open nor make
  // the close timer fire while the pointer is still over it).
  void container;
  void rail;
}

// Capture one bar's label box at a given open state WITHOUT leaving the
// label transformed: `restScaleLabel` clears the transform first, but the
// CSS `--label-offset` (which translates the label by up to 2.05rem) is
// still applied — the box measured here is the rest position for that
// state, which is exactly what `draw()` interpolates between. The original
// `--label-offset` is restored afterwards so a capture during another
// flight never visibly jumps the label.
function captureLabelAt(bar, open) {
  const label = scaleLabelOf(bar);
  if (!label) return;
  const prevOffset = label.style.getPropertyValue("--label-offset");
  restScaleLabel(label, open);
  bar[open ? "_labelOpen" : "_labelClosed"] = boxInOwner(label, ownerOf(bar));
  if (prevOffset) label.style.setProperty("--label-offset", prevOffset);
  else label.style.removeProperty("--label-offset");
}

function morphRail(group, open, hover = false) {
  const card = railCardOf(group);
  const rail = group.closest?.(RAIL_SELECTOR) || null;
  const bars = [...group.querySelectorAll(BARS)].filter((bar) => bar.offsetWidth);
  // One hover clock for the whole flight (coil, width, header pieces).
  const hoverMs = hoverDuration();
  bars.forEach((bar) => { bar._railFlight = true; });

  // A previous flight's width animation (running, or finished with a held
  // fill:"both" end value) overrides the rail's INLINE width — including
  // during this flight's endpoint captures below. Drop it NOW, before any
  // measuring, so inline widths are the truth again (a rapid reversal
  // otherwise captures collapsed boxes and settles squashed).
  try { rail?._railWidthAnim?.cancel?.(); } catch { /* already gone */ }
  if (rail) rail._railWidthAnim = null;

  // A new morph supersedes any in-flight flight: release its pins first
  // (the new flight re-pins from the CURRENT boxes, below). Also drop the
  // previous flight's draw frames so stale pinned geometry never survives
  // into the recapture.
  if (rail) {
    flyUnpinAll(card);
    unpinProgressBars(group);
    unpinProgressItems(group);
  }
  bars.forEach((bar) => { delete bar._morphFrame; });
  unpinProgressDetails(group);
  bars.forEach((bar) => { delete bar._detailOpen; });
  unpinRailCardWidth(card);
  const doneMorphing = markMorphing([group]);
  const collapsedWidth = parseFloat(getComputedStyle(document.documentElement).fontSize) * 6.5 || 104;
  const startWidth = rail?.getBoundingClientRect?.().width || collapsedWidth;

  if (!rail) {
    // No rail (shouldn't happen for rail cards, but keep the plain morph):
    // capture both endpoints in the two layouts, synchronously.
    bars.forEach((bar) => { bar[open ? "_closed" : "_open"] = box(bar); captureLabelAt(bar, !open); });
    if (open) { card.classList.add("rail-card-expanded"); setGroup(group, true, hover); }
    bars.forEach((bar) => { bar[open ? "_open" : "_closed"] = box(bar); captureLabelAt(bar, open); });
    if (!open) { setGroup(group, false); card.classList.remove("rail-card-expanded"); }
    bars.forEach((bar) => { bar._railFlight = false; });
    return Promise.all(bars.map((bar, i) =>
      run(bar, open ? 1 : 0, STAGGER * (open ? i : bars.length - 1 - i), hoverMs)))
      .finally(doneMorphing);
  }

  // Height lock: the expanded layout is naturally shorter than the
  // collapsed stack. Pin the card to its COLLAPSED height for the whole
  // flight (and, after an OPEN, for the card's expanded lifetime —
  // releasing it at settle would pull following cards up), so nothing
  // below the card ever moves. On close it is released together with the
  // pins at settle, where the natural collapsed height equals the lock.
  const currentHeight = card.getBoundingClientRect?.().height || 0;
  const lockedHeight = card.style?.height || (currentHeight > 0 ? `${currentHeight}px` : "");
  if (lockedHeight && card.style) card.style.height = lockedHeight;

  const flyBefore = flyBoxes(card);

  // ---- Measure BOTH endpoints up front, synchronously (no paint between)
  // Every box the flight needs is captured NOW, in card coordinates, in
  // the two settled layouts. Nothing after this point reads live layout
  // except the label's natural box inside its (pinned) item. This is the
  // change that kills the twitch: previously each endpoint was measured
  // from a live, half-animated layout and re-measured at the mid-flight
  // flip, so every re-wrap teleported the drawn shapes.
  let targetWidth;
  let openDest = new Map();      // bar -> expanded bar box
  let openItemDest = new Map();  // bar -> expanded ITEM box (the pin box)
  const closedDest = new Map();    // bar -> collapsed ring box
  let closedHeader = null;       // header pieces in the collapsed layout
  const openHeaderIcons = new Map(); // stats/edit in the expanded layout
  let cardStartWidth = 0;        // card's own width at flight start (close pin)
  let cardEndWidth = 0;          // card's settled collapsed width (close)

  if (open) {
    targetWidth = measureExpandedCardWidth(card, rail) +
      (rail.getBoundingClientRect().width - rail.clientWidth || 0);
    // Start boxes: where the rings are right now.
    bars.forEach((bar) => { bar._closed = box(bar); captureLabelAt(bar, false); });
    // Expanded settled layout at the target width.
    card.classList.add("rail-card-expanded");
    rail.classList.add("rail-card-active");
    rail.style.setProperty("--rail-active-width", `${targetWidth}px`);
    setGroup(group, true, hover);
    // The rail's expanded CSS keys the full-width bar rows off `.expanded`
    // on the items (a hover-only `setGroup` deliberately doesn't add it —
    // "not permanently expanded"), so the rail flight adds it directly;
    // the hover-only registry above is what lets a later hover-close
    // collapse it again.
    if (hover) group.querySelectorAll(ITEMS).forEach((item) => item.classList.add("expanded"));
    forceRailWidth(rail, targetWidth);
    bars.forEach((bar) => {
      if (!bar.offsetWidth) return;
      bar._open = box(bar);
      captureLabelAt(bar, true);
      const item = bar.closest(ITEMS);
      if (item) openItemDest.set(bar, box(item));
      // Detail line (elapsed / total): capture its expanded box in card
      // coordinates; converted to pinned-item coordinates below and pinned
      // there for the flight (see `pinProgressDetails`).
      const detail = item?.querySelector?.(".time-scale-progress-expanded");
      if (detail) bar._detailOpen = boxInOwner(detail, card);
    });
    openDest = new Map(bars.map((bar) => [bar, bar._open]));
  } else {
    targetWidth = collapsedWidth;
    // Start boxes: the settled expanded bars.
    cardStartWidth = card.getBoundingClientRect?.().width || 0;
    bars.forEach((bar) => {
      bar._open = box(bar); captureLabelAt(bar, true);
      const item = bar.closest?.(ITEMS);
      const detail = item?.querySelector?.(".time-scale-progress-expanded");
      if (detail) bar._detailOpen = boxInOwner(detail, card);
    });
    openItemDest = new Map(bars.map((bar) => {
      const item = bar.closest(ITEMS);
      return [bar, item ? box(item) : bar._open];
    }));
    openDest = new Map(bars.map((bar) => [bar, bar._open]));
    // Expanded header destinations for the icons (which have no collapsed
    // box — they fade out in place at their expanded spot).
    card.querySelectorAll(".stats-icon, .edit-icon").forEach((icon) => {
      const r = icon.getBoundingClientRect?.();
      if (r && r.width > 2 && r.height > 2) {
        openHeaderIcons.set(icon, { left: r.left, top: r.top, width: r.width, height: r.height });
      }
    });
    // Collapsed settled layout: ring destinations + header destinations.
    forceRailWidth(rail, collapsedWidth);
    setGroup(group, false);
    card.classList.remove("rail-card-expanded");
    bars.forEach((bar) => {
      if (!bar.offsetWidth) return;
      bar._closed = box(bar);
      captureLabelAt(bar, false);
    });
    bars.forEach((bar) => { if (bar._closed) closedDest.set(bar, bar._closed); });
    closedHeader = flyBoxes(card);
    cardEndWidth = card.getBoundingClientRect?.().width || 0;
    // Pin the card at its start width NOW: the collapsed layout above just
    // snapped its box to ~collapsed width, and this inline width holds it
    // wide until the shared width clock below shrinks it (same delay,
    // duration and easing as the rail container).
    if (cardStartWidth > 0.5 && cardEndWidth > 0.5 && Math.abs(cardStartWidth - cardEndWidth) > 0.5) {
      pinRailCardWidth(card, cardStartWidth);
    }
  }

  // ---- Pin everything at its DESTINATION, then fly -----------------------
  flyAnchorCard(card);

  // ONE shared close clock for card frame, rail container and header
  // pieces. Each bar runs with `|target-from|` scaling (see `run`), so a
  // bar starts after its stagger delay and takes `hoverMs` — the last
  // staggered bar (index 0 on close, whose stagger is the largest)
  // finishes at `hoverMs + STAGGER * (bars.length - 1)`. The frame holds
  // wide for that last stagger, then shrinks over `hoverMs`, landing
  // exactly when the contents finish. (On open the card/rail already
  // share `hoverMs` with the bars' start, so open is unchanged.)
  const lastStagger = STAGGER * Math.max(0, bars.length - 1);
  const closeWidthMs = open ? hoverMs : hoverMs;
  const closeWidthDelay = open ? 0 : lastStagger;

  // Progress items: pinned at their EXPANDED boxes (their layout size
  // never changes mid-flight, so `draw()` runs in fixed coordinates). The
  // draw frame's `now` is the bar's box RELATIVE to its pinned item, and
  // `_closed`/`_open` are re-expressed in that same frame — all captured
  // above in card coordinates, converted here once, never re-read live.
  bars.forEach((bar) => {
    const itemDest = openItemDest.get(bar);
    const barDest = openDest.get(bar);
    const item = bar.closest(ITEMS);
    if (!itemDest || !barDest || !item) return;
    const rel = { x: barDest.x - itemDest.x, y: barDest.y - itemDest.y, w: barDest.w, h: barDest.h };
    bar._open = rel;
    // The detail line's open box, relative to the pinned item (its pin
    // containing block) — captured from the expanded layout above via
    // `bar._detailOpen` (card coordinates), converted once here.
    const dOpen = bar._detailOpen;
    if (dOpen) {
      bar._detailOpen = {
        x: dOpen.x - itemDest.x,
        y: dOpen.y - itemDest.y,
        w: dOpen.w,
        h: dOpen.h,
      };
    }
    const closed = closedDest.get(bar) || bar._closed;
    if (closed) {
      bar._closed = {
        x: closed.x - itemDest.x,
        y: closed.y - itemDest.y,
        w: closed.w,
        h: closed.h,
      };
    }
    bar._morphFrame = { now: rel, pinnedItem: true, live: false };
  });
  pinProgressItems(card, group, openItemDest);
  pinProgressBars(group);
  pinProgressDetails(group);

  // Header pieces. On close they run on the SAME shared clock as the card
  // and the rail (see below) so nothing finishes ahead of anything else.
  if (open) {
    flyPinAndGo(card, flyBefore, true, hoverMs);
  } else {
    // Collapsed destinations for the moving pieces; the icons (no
    // collapsed box) stay pinned at their expanded spots and fade out.
    const dest = new Map(closedHeader || []);
    openHeaderIcons.forEach((iconBox, icon) => dest.set(icon, iconBox));
    if (dest.size) flyPinAt(card, dest, flyBefore, false, closeWidthMs);
  }

  // Draw the first frame immediately (pinned coordinates, `_t` unchanged)
  // so nothing paints the raw flipped layout for a frame before the coil
  // starts — that one-frame paint was another visible teleport.
  bars.forEach((bar) => draw(bar));

  // Back to the START width so the width animation runs WITH the morph.
  // (All endpoints are already captured; the live layout underneath the
  // pins can re-wrap however it likes.)
  forceRailWidth(rail, startWidth);

  // One shared clock: coil + width + header flight all run `hoverMs`.
  const morphDone = Promise.all(bars.map((bar, i) =>
    run(bar, open ? 1 : 0, STAGGER * (open ? i : bars.length - 1 - i), hoverMs)));
  // The width animation below is the ONLY width clock — the rail's CSS
  // `transition: width 0.45s` must not run alongside it. On close the
  // transition rushed to the collapsed width while the coil was still
  // wide: the pinned bar stuck out past the rail's `overflow-x: hidden`
  // and was clipped to nothing ("bars disappear during collapse").
  const widthPrevTransition = rail.style.transition;
  rail.style.transition = "none";
  // The rail clips on x (`overflow-x: hidden`). During a close the pinned
  // items/bars legitimately extend past the narrowing rail for the first
  // part of the flight (they're mid-coil, still wide). Let them paint
  // over the page edge instead of being sliced off — the card already
  // clips its own contents visually (see `.rail-card-expanded` overflow),
  // and at settle everything is back inside. Restored on settle.
  const widthPrevOverflowX = rail.style.overflowX;
  rail.style.overflowX = "visible";
  // One shared close clock (see `closeWidthMs` above): the CARD
  // (div.time-scale, pinned inline at its start width) and the whole
  // "Time Scales" rail container shrink on the identical WAAPI
  // delay/duration/easing, finishing exactly when the last bar finishes
  // coiling — so frame, container and contents move together instead of
  // the frame snapping shut at +0ms while the container lags behind.
  const widthMs = open ? hoverMs : closeWidthMs;
  const widthDelay = open ? 0 : closeWidthDelay;
  const widthDone = animateRailWidth(rail, startWidth, targetWidth, widthMs, widthDelay, "width");
  // The card's own width animation (close only; see `pinRailCardWidth`).
  let cardWidthDone = null;
  if (!open && card._cardWidthPin && cardStartWidth > 0.5 && cardEndWidth > 0.5) {
    cardWidthDone = animateRailWidth(card, cardStartWidth, cardEndWidth, widthMs, widthDelay, "cardWidth");
  }

  const unpinFlight = () => {
    unpinProgressItems(group);
    unpinProgressBars(group);
    unpinProgressDetails(group);
    unpinRailCardWidth(card);
    bars.forEach((bar) => {
      delete bar._morphFrame;
      // The captured `_closed`/`_open` boxes are expressed relative to the
      // PINNED item (see the pinning above). Once the pins release, `draw()`
      // falls back to the LIVE box (card coordinates) — leaving the stale
      // relative boxes in place made every later redraw (the settle redraw
      // here, and the per-second `updateProgressIndicator` refresh) paint
      // the coil/labels offset from their real boxes: at t=1 the settled
      // bar sat ~a row too high, overlapping the card header. Dropping them
      // makes `draw()` use the live box for both endpoints, which is exactly
      // right at a settled endpoint (t=0 ring / t=1 bar). The next flight
      // recaptures fresh boxes before it starts.
      delete bar._closed;
      delete bar._open;
      delete bar._targetT;
      bar._railFlight = false;
      const svg = bar.querySelector(".progress-morph-shape");
      if (svg) {
        svg.style.transform = "";
        svg.style.width = "";
        svg.style.height = "";
        svg.style.left = "";
        svg.style.top = "";
        svg.style.right = "";
        svg.style.bottom = "";
      }
    });
    flyUnpinAll(card);
  };

  return Promise.all([morphDone, widthDone, ...(cardWidthDone ? [cardWidthDone] : [])])
    .then(() => {
      if (open) {
        // Commit the END width inline BEFORE releasing the pins (and cancel
        // the WAAPI flight, whose held end value would keep overriding the
        // inline style). Unpinning into a collapsed-width layout collapsed
        // the expanded card around the pins; setting the end width inline
        // (and forcing reflow) makes the live boxes coincide with the pins,
        // so releasing them changes nothing on screen. The height lock
        // STAYS (expanded lifetime).
        widthDone.cancel?.();
        // Same no-paint settle discipline as the close path: suppress
        // transitions, commit the end width, unpin, redraw, reflow — all
        // synchronous — so no intermediate label position can paint for a
        // frame at the end of the open either.
        rail.classList.add("rail-settling");
        rail.style.transition = "none";
        rail.style.width = `${targetWidth}px`;
        void rail.offsetWidth;
        rail.style.transition = widthPrevTransition;
        rail.style.overflowX = widthPrevOverflowX;
        unpinFlight();
        bars.forEach((bar) => draw(bar));
        void rail.offsetWidth;
        rail.classList.remove("rail-settling");
        return;
      }
      // Close: cancel the WAAPI widths first (they would keep painting
      // their interpolated widths — including the card's, which is pinned
      // inline at its start width), commit the collapsed rail width
      // inline, flip the layout to collapsed, THEN release every pin in
      // the same frame. The card-width pin is released too: its WAAPI end
      // value equals the collapsed card width the live layout resolves to,
      // so the box doesn't move. The rings are already drawn at their
      // collapsed destinations, so the flip + unpin is invisible; the
      // height lock is released with the pins (natural collapsed height
      // == locked height).
      widthDone.cancel?.();
      cardWidthDone?.cancel?.();
      // The whole settle (width commit, layout flip, pin release, redraw)
      // happens in ONE synchronous block, then a forced reflow — so the
      // browser can only paint the settled state. Without the reflow the
      // intermediate state (pins gone, labels not yet redrawn in live
      // coordinates) could paint for a frame: the labels flickered once
      // at the very end of the collapse.
      rail.classList.add("rail-settling");
      rail.style.transition = "none";
      rail.style.width = `${collapsedWidth}px`;
      void rail.offsetWidth;
      setGroup(group, false);
      card.classList.remove("rail-card-expanded");
      rail.classList.remove("rail-card-active");
      rail.style.removeProperty("--rail-active-width");
      rail.style.removeProperty("width");
      rail.style.transition = widthPrevTransition;
      rail.style.overflowX = widthPrevOverflowX;
      unpinFlight();
      card.style?.removeProperty("height");
      bars.forEach((bar) => draw(bar));
      void rail.offsetWidth;
      rail.classList.remove("rail-settling");
    })
    .finally(doneMorphing);
}

// Toggle one rail group (click): opening closes every other open card
// first; the clicked card opens/closes through the pinned flight.
function morphItem(group) {
  if (isRailGroup(group)) {
    if (isOpen(group)) {
      morphRail(group, false);
    } else {
      closeOtherRailCards(group);
      morphRail(group, true);
    }
    return Promise.resolve();
  }
  return morph([group], () => setGroup(group, !isOpen(group)));
}

