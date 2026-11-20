import { addTrack, deleteSelectedClip, removeTopTrack, splitAtPlayhead } from "../services/editor";
import { attachTimelineInteractions } from "../services/timelineDrag";
import { getState, setState, subscribe } from "../state/store";
import { clipDuration, MAX_TRACKS, totalDuration } from "../state/timelineMath";
import type { Clip } from "../types";
import { icons } from "../ui/icons";
import { LABEL_WIDTH, RULER_HEIGHT, TRACK_HEIGHT } from "../ui/timelineLayout";
import { shapeIcon, SHAPE_LABELS } from "../overlay/shapeRenderer";
import { clamp, escapeHtml, query } from "../utils/dom";
import { formatRuler } from "../utils/format";
import { wheelZoomFactor } from "../utils/wheel";
import { mountClipVisuals } from "./clipVisuals";
import { showTimelineClipMenu, showTimelineEmptyMenu } from "./contextMenus";

const MIN_ZOOM = 5;
const MAX_ZOOM = 240;
/** Empty space kept after the last clip, in seconds. */
const TAIL_SECONDS = 10;
/** Smallest ruler label spacing, in pixels. */
const MIN_LABEL_GAP = 90;
const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];

/** A small diamond on the clip for each keyframe, at its moment. */
function keyframeMarks(clip: Clip, zoom: number): string {
  const length = clipDuration(clip);
  // A keyframe at the very start or end would be half cut off by the clip's edge: keep its diamond just inside.
  const width = Math.max(2, length * zoom);
  const inside = (x: number) => Math.min(Math.max(x, 9), Math.max(9, width - 9));
  return clip.keyframes
    .filter((k) => k.time >= 0 && k.time <= length)
    .map((k) => `<span class="kf-line" style="left:${inside(k.time * zoom)}px"></span><span class="kf-mark" style="left:${inside(k.time * zoom)}px"></span>`)
    .join("");
}

export function mountTimeline(root: HTMLElement): void {
  root.style.setProperty("--track-h", `${TRACK_HEIGHT}px`);
  root.style.setProperty("--ruler-h", `${RULER_HEIGHT}px`);
  root.style.setProperty("--label-w", `${LABEL_WIDTH}px`);

  root.innerHTML = `
    <div class="panel-header timeline-header">
      <h2>Timeline</h2>
      <div class="timeline-tools">
        <button class="icon-btn" data-action="split" title="Split at playhead (S)">${icons.scissors}</button>
        <button class="icon-btn" data-action="delete" title="Delete selected clip (Del)">${icons.trash}</button>
      </div>
      <div class="timeline-tools">
        <button class="btn btn-small" data-action="add-track" title="Add a track on top">${icons.plus}<span>Track</span></button>
        <button class="btn btn-small" data-action="remove-track" title="Remove the top track (must be empty)">${icons.close}<span>Track</span></button>
      </div>
      <div class="timeline-spacer"></div>
      <span class="timeline-hint">Scroll to zoom · Alt to drag without sticking</span>
      <div class="zoom-control">
        <button class="icon-btn" data-action="zoom-out" title="Zoom out">${icons.zoomOut}</button>
        <input type="range" class="slider" data-role="zoom" min="${MIN_ZOOM}" max="${MAX_ZOOM}" step="1" />
        <button class="icon-btn" data-action="zoom-in" title="Zoom in">${icons.zoomIn}</button>
      </div>
    </div>
    <div class="timeline-body">
      <div class="timeline-scroll">
        <div class="timeline-inner">
          <div class="track-labels"><div class="track-label-corner"></div><div class="track-label-list"></div></div>
          <div class="timeline-content">
            <div class="ruler"></div>
            <div class="tracks"></div>
            <div class="playhead"><div class="playhead-head"></div></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const scroll = query(root, ".timeline-scroll");
  const content = query(root, ".timeline-content");
  const ruler = query(root, ".ruler");
  const tracksEl = query(root, ".tracks");
  const labelList = query(root, ".track-label-list");
  const playhead = query(root, ".playhead");
  const zoomSlider = query<HTMLInputElement>(root, '[data-role="zoom"]');
  const removeTrackBtn = query<HTMLButtonElement>(root, '[data-action="remove-track"]');
  const addTrackBtn = query<HTMLButtonElement>(root, '[data-action="add-track"]');

  // Film strips and waveforms drawn on the clips.
  const visuals = mountClipVisuals(scroll, tracksEl);

  const setZoom = (zoom: number) => setState({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) });
  query(root, '[data-action="split"]').addEventListener("click", splitAtPlayhead);
  query(root, '[data-action="delete"]').addEventListener("click", deleteSelectedClip);
  addTrackBtn.addEventListener("click", addTrack);
  removeTrackBtn.addEventListener("click", removeTopTrack);
  query(root, '[data-action="zoom-in"]').addEventListener("click", () => setZoom(getState().zoom * 1.4));
  query(root, '[data-action="zoom-out"]').addEventListener("click", () => setZoom(getState().zoom / 1.4));
  zoomSlider.addEventListener("input", () => setZoom(Number(zoomSlider.value)));
  // Mouse wheel over the timeline: zoom in and out, around the mouse so the moment under it stays put.
  //   Shift + wheel (or a sideways swipe) scrolls left and right; Alt + wheel scrolls up and down.
  scroll.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        scroll.scrollLeft += event.deltaX || event.deltaY;
        return;
      }
      if (event.altKey) {
        scroll.scrollTop += event.deltaY;
        return;
      }

      const { zoom } = getState();
      const next = clamp(zoom * wheelZoomFactor(event), MIN_ZOOM, MAX_ZOOM);
      if (next === zoom) return;
      const timeUnderMouse = (event.clientX - content.getBoundingClientRect().left) / zoom;
      setState({ zoom: next }); // redraws the timeline straight away
      scroll.scrollLeft += timeUnderMouse * (next - zoom);
    },
    { passive: false },
  );

  // Scrubbing, moving clips and trimming edges all live in timelineDrag.ts.
  attachTimelineInteractions(scroll, content, tracksEl);

  // Right-click: a clip opens its menu, empty space on the tracks opens the track menu.
  content.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const target = event.target as HTMLElement;
    if (target.closest(".ruler")) return;
    const clip = target.closest<HTMLElement>(".clip");
    if (clip) showTimelineClipMenu(event.clientX, event.clientY, clip.dataset.id!);
    else showTimelineEmptyMenu(event.clientX, event.clientY);
  });

  const renderRuler = (width: number, zoom: number) => {
    const step = RULER_STEPS.find((s) => s * zoom >= MIN_LABEL_GAP) ?? RULER_STEPS[RULER_STEPS.length - 1];
    const minor = step / 5;
    const ticks: string[] = [];
    // Only the marks near what is on screen (plus a screen's worth on each side): a long timeline
    // would otherwise have thousands of them to draw every time anything changes.
    const tickSpacing = minor * zoom;
    const fromX = Math.max(0, scroll.scrollLeft - LABEL_WIDTH - scroll.clientWidth);
    const toX = Math.min(width, scroll.scrollLeft - LABEL_WIDTH + scroll.clientWidth * 2);
    for (let i = Math.floor(fromX / tickSpacing); i * tickSpacing <= toX; i++) {
      const t = i * minor;
      const isMajor = i % 5 === 0;
      const label = isMajor ? `<span>${formatRuler(t)}</span>` : "";
      ticks.push(`<div class="tick ${isMajor ? "tick-major" : ""}" style="left:${t * zoom}px">${label}</div>`);
    }
    ruler.innerHTML = ticks.join("");
  };

  /** Shapes show their own shape (white, on the clip) so they are easy to find in the timeline. */
  const shapeMark = (clip: Clip) =>
    clip.kind === "shape" && clip.overlay?.shape
      ? `<img class="clip-icon" src="${shapeIcon(clip.overlay.shape.kind, "#ffffff")}" alt="" draggable="false" />`
      : "";

  const renderTracks = () => {
    const { clips, assets, selectedClipId, zoom, trackCount } = getState();
    const rows: string[] = [];
    const labels: string[] = [];
    // The top track is drawn first.
    for (let track = trackCount - 1; track >= 0; track--) {
      const clipsHtml = clips
        .filter((c) => c.track === track)
        .map((clip) => {
          const fileName = assets.find((a) => a.id === clip.assetId)?.name ?? "Missing file";
          const name =
            clip.kind === "text"
              ? clip.overlay?.text?.text.split("\n")[0] || "Text"
              : clip.kind === "shape"
                ? SHAPE_LABELS[clip.overlay?.shape?.kind ?? "rectangle"]
                : clip.kind === "audio"
                  ? `♪ ${fileName}`
                  : fileName;
          const selected = clip.id === selectedClipId ? "is-selected" : "";
          // Pictures show their picture, tiled along the clip. Videos and sounds get their strip /
          // waveform drawn into this box afterwards (see clipVisuals.ts).
          const pictureUrl = clip.kind === "image" ? assets.find((a) => a.id === clip.assetId)?.url : undefined;
          const pictureStyle = pictureUrl ? ` style="background-image:url(&quot;${escapeHtml(pictureUrl)}&quot;)"` : "";
          return `<div class="clip clip-${clip.kind} ${selected}" data-id="${clip.id}"
                    style="left:${clip.start * zoom}px;width:${Math.max(2, clipDuration(clip) * zoom)}px">
                    <div class="clip-visual"${pictureStyle}></div>
                    ${keyframeMarks(clip, zoom)}
                    <span class="clip-handle clip-handle-in"></span>
                    <span class="clip-name">${shapeMark(clip)}${escapeHtml(name)}</span>
                    <span class="clip-handle clip-handle-out"></span>
                  </div>`;
        })
        .join("");
      rows.push(`<div class="track-row" data-track="${track}">${clipsHtml}</div>`);
      labels.push(`<div class="track-label">T${track + 1}</div>`);
    }
    tracksEl.innerHTML = rows.join("");
    labelList.innerHTML = labels.join("");

    const topTrackBusy = clips.some((c) => c.track === trackCount - 1);
    removeTrackBtn.disabled = trackCount <= 1 || topTrackBusy;
    addTrackBtn.disabled = trackCount >= MAX_TRACKS;
    visuals.update();
  };

  const renderAll = () => {
    const { clips, zoom } = getState();
    const visible = Math.max(0, scroll.clientWidth - LABEL_WIDTH);
    const width = Math.max(visible, (totalDuration(clips) + TAIL_SECONDS) * zoom);
    content.style.width = `${width}px`;
    zoomSlider.value = String(zoom);
    renderRuler(width, zoom);
    renderTracks();
    movePlayhead();
  };

  const movePlayhead = () => {
    const { playhead: t, zoom, playing } = getState();
    const x = t * zoom;
    playhead.style.transform = `translateX(${x}px)`;
    const visibleWidth = scroll.clientWidth - LABEL_WIDTH;
    if (playing && (x > scroll.scrollLeft + visibleWidth - 40 || x < scroll.scrollLeft)) {
      scroll.scrollLeft = Math.max(0, x - 60);
    }
  };

  // The ruler only draws the marks near the screen, so scrolling draws the ones that come into view.
  let rulerFrame = 0;
  scroll.addEventListener(
    "scroll",
    () => {
      cancelAnimationFrame(rulerFrame);
      rulerFrame = requestAnimationFrame(() => {
        const { zoom, clips } = getState();
        const visible = Math.max(0, scroll.clientWidth - LABEL_WIDTH);
        renderRuler(Math.max(visible, (totalDuration(clips) + TAIL_SECONDS) * zoom), zoom);
      });
    },
    { passive: true },
  );

  subscribe(["clips", "assets", "selectedClipId", "zoom", "trackCount"], renderAll);
  subscribe(["playhead"], movePlayhead);
  window.addEventListener("resize", renderAll);
  renderAll();
}
