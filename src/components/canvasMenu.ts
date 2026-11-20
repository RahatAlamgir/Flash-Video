import { CANVAS_PRESETS } from "../overlay/canvasPresets";
import { canvasSize, describeAspect } from "../overlay/frame";
import { MAX_CANVAS, MIN_CANVAS, setCanvasSize, useAutomaticCanvas } from "../services/canvasEditor";
import { getState, subscribe } from "../state/store";
import { icons } from "../ui/icons";
import { query } from "../utils/dom";

/**
 * The Canvas dropdown in the top bar: shows the current canvas size and opens a menu to pick a
 * preset, type an exact size, or go back to following the first video.
 */

/** Dispatched on `window` (for example by the size label on the preview) to open this menu. */
export const OPEN_CANVAS_MENU = "flash:open-canvas-menu";

export function mountCanvasMenu(root: HTMLElement): void {
  root.className = "menu-anchor";
  root.innerHTML = `
    <button class="btn" data-role="trigger" aria-haspopup="true" aria-expanded="false" title="Canvas size">
      ${icons.canvas}<span data-role="label"></span>${icons.chevronDown}
    </button>
    <div class="menu" role="menu" hidden></div>
  `;
  const trigger = query<HTMLButtonElement>(root, '[data-role="trigger"]');
  const label = query(root, '[data-role="label"]');
  const menu = query(root, ".menu");

  // ----- the menu's content, built once -----
  const presetRows = CANVAS_PRESETS.map((preset, i) => {
    // a little box in the shape of the canvas, then its name
    const box =
      preset.width >= preset.height
        ? `width:24px;height:${(24 * preset.height) / preset.width}px`
        : `height:24px;width:${(24 * preset.width) / preset.height}px`;
    return `
      <button class="menu-item" role="menuitem" data-preset="${i}">
        <span class="menu-shape"><span style="${box}"></span></span>
        <span class="menu-name">${preset.label}</span>
        <span class="menu-meta">${preset.width} × ${preset.height} · ${describeAspect(preset.width, preset.height)}</span>
      </button>`;
  }).join("");

  menu.innerHTML = `
    <div class="menu-title">Canvas size</div>
    ${presetRows}
    <div class="menu-divider"></div>
    <div class="menu-custom">
      <label>Width <input type="number" class="input" data-canvas="width" min="${MIN_CANVAS}" max="${MAX_CANVAS}" step="2" /></label>
      <span class="menu-times">×</span>
      <label>Height <input type="number" class="input" data-canvas="height" min="${MIN_CANVAS}" max="${MAX_CANVAS}" step="2" /></label>
    </div>
    <button class="menu-item" role="menuitem" data-action="auto-canvas">
      <span class="menu-name">Follow the first video</span>
      <span class="menu-meta" data-role="auto-note"></span>
    </button>
    <p class="menu-hint">You can also drag the handles on the edge of the preview. Hold Shift to keep the shape.</p>
  `;

  /** Show the current canvas in the button and in the menu (skips a box being typed in). */
  const refresh = () => {
    const { width, height } = canvasSize();
    const automatic = getState().canvas === null;
    label.textContent = `${width} × ${height}`;
    trigger.title = `Canvas size · ${describeAspect(width, height)}${automatic ? " · follows the first video" : ""}`;

    menu.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((row) => {
      const preset = CANVAS_PRESETS[Number(row.dataset.preset)];
      row.classList.toggle("is-active", preset.width === width && preset.height === height);
    });
    menu.querySelectorAll<HTMLInputElement>("[data-canvas]").forEach((input) => {
      if (document.activeElement !== input) input.value = String(input.dataset.canvas === "width" ? width : height);
    });
    const auto = query<HTMLButtonElement>(menu, '[data-action="auto-canvas"]');
    auto.classList.toggle("is-active", automatic);
    query(menu, '[data-role="auto-note"]').textContent = automatic ? "on" : "";
  };

  // ----- opening and closing -----
  const setOpen = (open: boolean) => {
    menu.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) refresh();
  };
  const isOpen = () => !menu.hidden;

  trigger.addEventListener("click", () => setOpen(!isOpen()));
  window.addEventListener(OPEN_CANVAS_MENU, () => setOpen(true));
  window.addEventListener("pointerdown", (event) => {
    if (isOpen() && !root.contains(event.target as Node)) setOpen(false);
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) {
      setOpen(false);
      trigger.focus();
    }
  });

  // ----- the choices -----
  menu.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((row) => {
    row.addEventListener("click", () => {
      const preset = CANVAS_PRESETS[Number(row.dataset.preset)];
      setCanvasSize(preset.width, preset.height);
      setOpen(false);
    });
  });
  menu.querySelectorAll<HTMLInputElement>("[data-canvas]").forEach((input) => {
    input.addEventListener("change", () => {
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      const { width, height } = canvasSize();
      if (input.dataset.canvas === "width") setCanvasSize(value, height);
      else setCanvasSize(width, value);
    });
  });
  query(menu, '[data-action="auto-canvas"]').addEventListener("click", () => {
    useAutomaticCanvas();
    setOpen(false);
  });

  subscribe(["canvas", "clips", "assets"], refresh);
  refresh();
}
