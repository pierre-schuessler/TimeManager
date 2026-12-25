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
  const now = box(bar);
  const t = bar._t ?? 0;
  const closed = bar._closed ?? now, open = bar._open ?? now;

  const move = ease(t);           // position, length and thickness advance together
  const curl = ease(t / 0.7);     // uncoils on the way

  const ringW = closed.w * 0.125;
  const R = closed.w / 2 - ringW / 2 - 1;
  const barW = open.h - 2;
  const width = lerp(ringW, barW, move);
  const L = lerp(2 * Math.PI * R, Math.max(0, open.w - barW), move);
  const angle = 2 * Math.PI * (1 - curl);
  const r = angle > 0.02 ? L / angle : 0;

  // The middle of the shape travels in a straight line from ring centre to bar centre.
  const cx = lerp(closed.x + closed.w / 2, open.x + open.w / 2, move) - now.x;
  const cy = lerp(closed.y + closed.h / 2, open.y + open.h / 2, move) - now.y;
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
      summary.style.left = `${lerp(closed.x, open.x, move) - now.x}px`;
      summary.style.top = `${lerp(closed.y, open.y, move) - now.y}px`;
      summary.style.width = `${lerp(closed.w, open.w, move)}px`;
      summary.style.height = `${lerp(closed.h, open.h, move)}px`;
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
      const natural = boxInOwner(scaleLabel, ownerOf(bar));
      const labelX = lerp(closedLabel.x, openLabel.x, move);
      const labelY = lerp(closedLabel.y, openLabel.y, move);
      scaleLabel.style.transform = `translate(${labelX - natural.x}px, ${labelY - natural.y}px)`;
    }
    scaleLabel.style.setProperty("--label-offset", `${LABEL_REST_OFFSET * (1 - t)}rem`);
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
    label.style.transform = t < 0.25
      ? `translate(${cx - now.w / 2}px, ${cy - now.h / 2}px)` : "";
  }
}

const observer = typeof ResizeObserver === "function"
  ? new ResizeObserver((entries) => entries.forEach(({ target }) => { if (!target._frame) draw(target); }))
  : { observe() {}, unobserve() {}, disconnect() {} };

function run(bar, target, delay) {
  cancelAnimationFrame(bar._frame);
  const from = bar._t ?? target;
  const time = reduced() ? 0 : duration() * Math.abs(target - from);
  const begin = performance.now() + (time ? delay : 0);
  bar._morphing = true;
  return new Promise((done) => {
    const step = (now) => {
      if (!bar.isConnected) {
        bar._morphing = false;
        clearSummaryGeometry(bar);
        return done();
      }
      const k = time ? clamp((now - begin) / time) : 1;
      bar._t = lerp(from, target, k);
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
  const groups = [...document.querySelectorAll(GROUPS)].filter((group) => !group.closest("#focused-task-root"));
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
