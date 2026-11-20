import { clamp } from "../utils/dom";
import { wheelZoomFactor } from "../utils/wheel";

/**
 * Zooming and panning the canvas view in the preview (this only changes how it is shown,
 * not the project).
 *  - mouse wheel over the preview zooms in and out around the mouse
 *  - the + and - buttons zoom around the middle; the label ("Fit" or a percentage) goes back to Fit
 *  - drag the dark background, Ctrl + drag from anywhere, or drag with the middle mouse button, to move around
 *  - Shift + wheel pans sideways, Alt + wheel pans up and down; double-click the background to fit
 */

export const MIN_VIEW_ZOOM = 0.25;
export const MAX_VIEW_ZOOM = 8;
const BUTTON_STEP = 1.25;
/** How far past the edge of the canvas you may pan, in pixels. */
const PAN_SLACK = 60;

export interface PreviewZoom {
  /** 1 = the canvas fits the window; 2 = twice as big. */
  zoom: () => number;
  /** Set the canvas box to this size, keep it in a sensible place, and apply the pan. */
  place: (wrap: HTMLElement, width: number, height: number) => void;
}

export function mountPreviewZoom(stage: HTMLElement, controls: HTMLElement, onChange: () => void): PreviewZoom {
  let zoom = 1;
  let panX = 0;
  let panY = 0;

  controls.innerHTML = `
    <button type="button" class="zoom-btn" data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button>
    <button type="button" class="zoom-label" data-zoom="fit" title="Fit the canvas to the window. Scroll to zoom; Ctrl + drag, middle-drag or Shift / Alt + scroll to move around."></button>
    <button type="button" class="zoom-btn" data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>
  `;
  const label = controls.querySelector<HTMLElement>(".zoom-label")!;

  /** Zoom by `factor`, keeping the canvas point at (mx, my) (relative to the stage's middle) where it is. */
  const zoomBy = (factor: number, mx = 0, my = 0) => {
    const next = clamp(zoom * factor, MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
    const applied = next / zoom;
    if (applied === 1) return;
    panX = mx - (mx - panX) * applied;
    panY = my - (my - panY) * applied;
    zoom = next;
    onChange();
  };

  const fit = () => {
    zoom = 1;
    panX = 0;
    panY = 0;
    onChange();
  };

  controls.addEventListener("pointerdown", (event) => event.stopPropagation());
  controls.addEventListener("click", (event) => {
    const action = (event.target as HTMLElement).closest<HTMLElement>("[data-zoom]")?.dataset.zoom;
    if (action === "in") zoomBy(BUTTON_STEP);
    else if (action === "out") zoomBy(1 / BUTTON_STEP);
    else if (action === "fit") fit();
  });

  // Wheel: zoom around the mouse (or pan with Shift / Alt).
  stage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        panX -= event.deltaX || event.deltaY;
        onChange();
        return;
      }
      if (event.altKey) {
        panY -= event.deltaY;
        onChange();
        return;
      }
      const rect = stage.getBoundingClientRect();
      zoomBy(wheelZoomFactor(event), event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2));
    },
    { passive: false },
  );

  // Drag to pan: the dark background (left button), Ctrl + drag from anywhere, or the middle button.
  // (Capture phase, so Ctrl / middle drag move the view instead of selecting or moving what is under the mouse.)
  stage.addEventListener(
    "pointerdown",
    (event) => {
    const onBackground = event.target === stage;
    if (!(event.button === 1 || (event.button === 0 && (onBackground || event.ctrlKey)))) return;
    event.preventDefault();
    if (!onBackground) event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY, panX, panY };
    const onMove = (e: PointerEvent) => {
      panX = start.panX + (e.clientX - start.x);
      panY = start.panY + (e.clientY - start.y);
      onChange();
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    },
    true,
  );
  stage.addEventListener("dblclick", (event) => {
    if (event.target === stage) fit();
  });

  return {
    zoom: () => zoom,
    place(wrap, width, height) {
      wrap.style.width = `${Math.floor(width)}px`;
      wrap.style.height = `${Math.floor(height)}px`;

      // Where the canvas may be moved: when it is bigger than the window, until its far edge reaches
      // (nearly) the window's edge; when it is smaller, it stays in the middle.
      const limitX = width > stage.clientWidth ? (width - stage.clientWidth) / 2 + PAN_SLACK : 0;
      const limitY = height > stage.clientHeight ? (height - stage.clientHeight) / 2 + PAN_SLACK : 0;
      panX = clamp(panX, -limitX, limitX);
      panY = clamp(panY, -limitY, limitY);
      wrap.style.transform = panX || panY ? `translate(${panX}px, ${panY}px)` : "";

      label.textContent = zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`;
      stage.classList.toggle("is-zoomed", zoom !== 1);
    },
  };
}
