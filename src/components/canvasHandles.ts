import { NICE_SIZES } from "../overlay/canvasPresets";
import { canvasSize, describeAspect } from "../overlay/frame";
import { setCanvasSize } from "../services/canvasEditor";
import { getState, subscribe } from "../state/store";
import { OPEN_CANVAS_MENU } from "./canvasMenu";

/**
 * Shows the canvas size on the preview and lets you resize the canvas by dragging the handles
 * on its right edge, bottom edge and bottom-right corner.
 *  - Shift keeps the canvas's shape
 *  - sizes click onto common values (1080, 1920...) when close; hold Alt to turn that off
 */

type Handle = "e" | "s" | "se";
const HANDLES: Handle[] = ["e", "s", "se"];
/** How close (in screen pixels) a size must be to a common value to click onto it. */
const SNAP_PIXELS = 8;

function snapToNiceSize(value: number, tolerance: number): number {
  const near = NICE_SIZES.find((size) => Math.abs(size - value) <= tolerance);
  return near ?? value;
}

/**
 * `wrap` is the canvas box on screen; `selection` is the layer the handles are drawn in;
 * `chip` is the label that shows the size.
 */
export function mountCanvasHandles(wrap: HTMLElement, selection: HTMLElement, chip: HTMLButtonElement): void {
  for (const handle of HANDLES) {
    const el = document.createElement("div");
    el.className = `canvas-handle canvas-handle-${handle}`;
    el.dataset.canvasHandle = handle;
    el.title = "Drag to resize the canvas (hold Shift to keep its shape)";
    selection.appendChild(el);
  }

  selection.addEventListener("pointerdown", (event) => {
    const handle = (event.target as HTMLElement).dataset.canvasHandle as Handle | undefined;
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const start = canvasSize();
    // How many screen pixels one canvas pixel takes up right now (held fixed during the drag).
    const scale = wrap.getBoundingClientRect().width / start.width;
    const aspect = start.width / start.height;

    const onMove = (e: PointerEvent) => {
      let width = start.width + (handle === "s" ? 0 : (e.clientX - event.clientX) / scale);
      let height = start.height + (handle === "e" ? 0 : (e.clientY - event.clientY) / scale);

      if (!e.altKey) {
        const tolerance = SNAP_PIXELS / scale;
        if (handle !== "s") width = snapToNiceSize(width, tolerance);
        if (handle !== "e") height = snapToNiceSize(height, tolerance);
      }
      if (e.shiftKey) {
        // Keep the shape: the side that was dragged decides the other.
        if (handle === "e") height = width / aspect;
        else if (handle === "s") width = height * aspect;
        else if (Math.abs(width / start.width - 1) >= Math.abs(height / start.height - 1)) height = width / aspect;
        else width = height * aspect;
      }
      setCanvasSize(width, height);
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  });

  // The label: size, shape, and whether it follows the first video. Clicking it opens the Canvas menu in the top bar.
  const updateChip = () => {
    const { width, height } = canvasSize();
    const automatic = getState().canvas === null;
    chip.textContent = `${width} × ${height} · ${describeAspect(width, height)}${automatic ? " · auto" : ""}`;
    chip.title = automatic
      ? "Canvas size (follows the first video). Click to change it."
      : "Canvas size. Click to change it.";
  };
  chip.addEventListener("click", (event) => {
    event.stopPropagation();
    window.dispatchEvent(new Event(OPEN_CANVAS_MENU));
  });
  subscribe(["canvas", "clips", "assets"], updateChip);
  updateChip();
}
