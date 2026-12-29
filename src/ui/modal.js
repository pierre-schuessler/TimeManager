// Shared modal helpers: open/close, submit/cancel wiring, loading overlay
// and the Tooltip singleton (ported from the v1 monolith).

import { app } from "./context.js";

export const Tooltip = {
  el: null,
  init() {
    if (!this.el) {
      this.el = document.createElement("div");
      this.el.id = "shared-tooltip";
      this.el.style.position = "fixed";
      this.el.style.pointerEvents = "none";
      this.el.style.zIndex = "99999";
      this.el.style.background = "#fff";
      this.el.style.border = "1px solid #ccc";
      this.el.style.boxShadow = "0 4px 15px rgba(0,0,0,0.2)";
      this.el.style.width = "280px";
      this.el.style.padding = "15px";
      this.el.style.borderRadius = "8px";
      this.el.style.color = "#333";
      this.el.style.textAlign = "left";
      this.el.style.opacity = "0";
      this.el.style.transition = "opacity 0.15s ease";
      document.body.appendChild(this.el);
    }
    return this.el;
  },
  show(content, event) {
    const tooltip = this.init();
    tooltip.innerHTML = content;
    tooltip.style.opacity = "1";
    this.move(event);
  },
  move(event) {
    if (!this.el || this.el.style.opacity === "0") return;
    const tooltipWidth = this.el.offsetWidth || 310;
    const tooltipHeight = this.el.offsetHeight || 150;
    let x = (event?.clientX ?? 0) - tooltipWidth / 2;
    let y = (event?.clientY ?? 0) - tooltipHeight - 15;

    if (x < 10) x = 10;
    if (x + tooltipWidth > (window.innerWidth || 1024) - 10) x = (window.innerWidth || 1024) - tooltipWidth - 10;
    if (y < 10) y = (event?.clientY ?? 0) + 20;

    this.el.style.left = x + "px";
    this.el.style.top = y + "px";
  },
  hide() {
    if (this.el) this.el.style.opacity = "0";
  },
  bind(element, contentGenerator) {
    if (!element) return;
    element.addEventListener("mouseenter", (e) => {
      if (app.isEditingAgenda) { this.hide(); return; }
      const content = typeof contentGenerator === "function" ? contentGenerator(element) : contentGenerator;
      if (content) this.show(content, e);
    });
    element.addEventListener("mousemove", (e) => {
      if (app.isEditingAgenda) { this.hide(); return; }
      this.move(e);
    });
    element.addEventListener("mouseleave", () => this.hide());
  },
};

let modalPressOrigin = null;

export function openModal(id = "modal") {
  modalPressOrigin = null;
  document.getElementById(id)?.classList.add("active");
}

let modalOnClose = null;

export function closeModal(id = "modal") {
  const onClose = modalOnClose;
  modalOnClose = null;
  modalPressOrigin = null;
  document.getElementById("delete-button")?.remove();
  document.getElementById("move-up-button")?.remove();
  const submitButton = document.getElementById("btn-submit");
  const cancelButton = document.getElementById("modal-cancel");

  if (submitButton) {
    submitButton.style.display = "";
    submitButton.disabled = false;
    submitButton.innerText = "";
    submitButton.onclick = null;
  }
  if (cancelButton) cancelButton.style.display = "";
  clearModalTitleInfo();
  const closeButton = document.querySelector(".close-btn");
  if (closeButton) closeButton.style.display = "";
  document.getElementById(id)?.classList.remove("active", "time-alert");
  if (typeof onClose === "function") {
    try {
      onClose();
    } catch (error) {
      console.error("modal close handler failed:", error);
    }
  }
}

export function showLoading() {
  document.getElementById("loading-overlay")?.classList.remove("hidden");
}

export function hideLoading() {
  document.getElementById("loading-overlay")?.classList.add("hidden");
}

/** Wire the static modal chrome (backdrop click, cancel, close button). */
export function initModalChrome() {
  const modal = document.getElementById("modal");
  // A press that starts inside the dialog and is released on the backdrop
  // still dispatches a click whose target is the backdrop. Only treat a
  // backdrop click as a dismissal when the press also started there.
  modal?.addEventListener("pointerdown", (event) => {
    modalPressOrigin = event.target === modal ? "backdrop" : "content";
  });
  modal?.addEventListener("pointercancel", () => {
    modalPressOrigin = null;
  });
  modal?.addEventListener("click", (event) => {
    const origin = modalPressOrigin;
    modalPressOrigin = null;
    if (event.target !== event.currentTarget) return;
    if (origin === "content") return;
    closeModal("modal");
  });
  document.getElementById("modal-cancel")?.addEventListener("click", () => closeModal("modal"));
  document.querySelector(".close-btn")?.addEventListener("click", () => closeModal("modal"));
}

/** Remove any title-info icon left over from a previous modal. */
export function clearModalTitleInfo() {
  document.querySelector("[data-modal-title-info]")?.remove();
}

/**
 * Replay the shared dialog entrance animation. The modal shell's own
 * transform transition can't play when content lands already active, so
 * callers opt in with a scoped keyframe class: remove, force a reflow,
 * re-add — every open animates, including back-to-back modal swaps.
 */
export function replayModalEnter(className = "mgr-modal-enter") {
  const content = document.querySelector("#modal .modal-content");
  if (!content?.classList) return;
  content.classList.remove(className);
  void content.offsetWidth;
  content.classList.add(className);
}

/**
 * Fill + show the shared modal. `onSubmit` is bound to #btn-submit;
 * `extraButtonsHtml` is inserted before #btn-submit (delete/move-up).
 * `titleInfoHtml`, when given, renders an info icon directly after the
 * title whose hover shows that HTML in the shared tooltip.
 * `enterClassName`, when given, replays that scoped entrance keyframe on
 * the dialog (see replayModalEnter).
 */
export function showModal({ title, bodyHtml, submitLabel, onSubmit, extraButtonsHtml = "", onOpen = null, onClose = null, titleInfoHtml = null, enterClassName = null }) {
  modalOnClose = typeof onClose === "function" ? onClose : null;
  // A normal modal replaces any time-alert styling left on the shell.
  document.getElementById("modal")?.classList.remove("time-alert");
  clearModalTitleInfo();
  const titleEl = document.getElementById("modal-title");
  titleEl.innerText = title;
  if (titleInfoHtml) {
    const icon = document.createElement("span");
    icon.className = "modal-title-info";
    icon.setAttribute("data-modal-title-info", "");
    icon.setAttribute("role", "img");
    icon.setAttribute("tabindex", "0");
    icon.setAttribute("aria-label", "About this dialog");
    icon.textContent = "ⓘ";
    titleEl.appendChild(icon);
    Tooltip.bind(icon, titleInfoHtml);
  }
  document.getElementById("modal-body").innerHTML = bodyHtml;
  const submit = document.getElementById("btn-submit");
  submit.style.display = "";
  submit.disabled = false;
  submit.innerText = submitLabel ?? "";
  // Remove any stale injected buttons before adding new ones.
  document.getElementById("delete-button")?.remove();
  document.getElementById("move-up-button")?.remove();
  if (extraButtonsHtml) submit.insertAdjacentHTML("beforebegin", extraButtonsHtml);
  if (onSubmit) {
    submit.onclick = () => {
      onSubmit();
    };
  }
  openModal("modal");
  if (enterClassName) replayModalEnter(enterClassName);
  if (onOpen) onOpen();
}
