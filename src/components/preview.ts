import { frameAspect } from "../overlay/frame";
import { initPlayback, seek, togglePlay } from "../services/playback";
import { getState, subscribe } from "../state/store";
import { totalDuration } from "../state/timelineMath";
import { icons } from "../ui/icons";
import { query } from "../utils/dom";
import { formatTime } from "../utils/format";
import { mountCanvasHandles } from "./canvasHandles";
import { mountPreviewZoom } from "./previewZoom";
import { mountOverlayLayer } from "./overlayLayer";

export function mountPreview(root: HTMLElement): void {
  root.innerHTML = `
    <div class="preview-stage">
      <button class="canvas-chip" type="button"></button>
      <div class="zoom-chip"></div>
      <div class="frame-wrap">
        <div class="preview-frame"></div>
        <div class="selection-layer"></div>
      </div>
      <div class="preview-placeholder">
        ${icons.film}
        <p>Add a clip to the timeline to preview it</p>
        <span>Click a video in the preview to move or resize it.</span>
      </div>
    </div>
    <div class="transport">
      <span class="timecode" data-role="current">00:00.00</span>
      <div class="transport-buttons">
        <button class="icon-btn" data-action="start" title="Go to start (Home)">${icons.skipBack}</button>
        <button class="icon-btn play-btn" data-action="play" title="Play / Pause (Space)">${icons.play}</button>
        <button class="icon-btn" data-action="end" title="Go to end (End)">${icons.skipForward}</button>
      </div>
      <span class="timecode timecode-dim" data-role="total">00:00.00</span>
    </div>
  `;

  const stage = query(root, ".preview-stage");
  const wrap = query(root, ".frame-wrap");
  const frame = query(root, ".preview-frame");
  const selection = query(root, ".selection-layer");
  const placeholder = query(root, ".preview-placeholder");
  const current = query(root, '[data-role="current"]');
  const total = query(root, '[data-role="total"]');
  const playBtn = query(root, '[data-action="play"]');

  // One video player per track goes inside the frame; text and pictures are drawn above them.
  initPlayback(frame);
  mountOverlayLayer(frame, selection);
  mountCanvasHandles(wrap, selection, query<HTMLButtonElement>(root, ".canvas-chip"));

  /**
   * Size the frame: as big as it can be inside the stage while keeping the canvas's shape ("fit"),
   * times the view zoom. The pan (moving around when zoomed in) is applied by `viewZoom.place`.
   */
  const fitFrame = () => {
    const availableW = stage.clientWidth;
    const availableH = stage.clientHeight;
    if (!availableW || !availableH) return;
    const aspect = frameAspect();
    // Leave a margin around the canvas so its edge handles are easy to grab.
    const margin = 22;
    const fitWidth = Math.max(40, Math.min(availableW - margin * 2, (availableH - margin * 2) * aspect));
    const width = fitWidth * viewZoom.zoom();
    viewZoom.place(wrap, width, width / aspect);
  };
  const viewZoom = mountPreviewZoom(stage, query(root, ".zoom-chip"), () => fitFrame());
  new ResizeObserver(fitFrame).observe(stage);
  fitFrame();

  // Clicking the video in the preview selects it (to move or resize it), so playing is done with the
  // Play button or the Space bar instead.
  playBtn.addEventListener("click", togglePlay);
  query(root, '[data-action="start"]').addEventListener("click", () => seek(0));
  query(root, '[data-action="end"]').addEventListener("click", () => seek(totalDuration(getState().clips)));

  subscribe(["playhead"], () => {
    current.textContent = formatTime(getState().playhead);
  });
  subscribe(["playing"], () => {
    playBtn.innerHTML = getState().playing ? icons.pause : icons.play;
  });
  subscribe(["clips", "assets", "canvas"], () => {
    const { clips } = getState();
    placeholder.classList.toggle("is-hidden", clips.length > 0);
    total.textContent = formatTime(totalDuration(clips));
    fitFrame(); // the canvas (or, when automatic, the first video clip) decides the frame's shape
  });
}
