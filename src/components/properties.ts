import { moveClipTo, trimClipEdge, updateClip } from "../services/editor";
import { updateVideoTransform } from "../services/videoEditor";
import { canvasSize } from "../overlay/frame";
import { getState, subscribe } from "../state/store";
import { clipDuration, MAX_SPEED, MIN_SPEED, totalDuration } from "../state/timelineMath";
import type { MediaAsset } from "../types";
import { escapeHtml, query } from "../utils/dom";
import { formatBytes, formatTime } from "../utils/format";
import { audioSectionHtml, bindAudioSection, refreshAudioSection } from "./audioSection";
import { makeSectionsCollapsible } from "./collapsible";
import { bindMotionSection, motionSectionHtml, refreshMotionSection } from "./motionSection";
import { bindOverlaySections, overlaySectionsHtml, refreshOverlaySections } from "./overlaySection";

type Field = "start" | "duration" | "inPoint" | "outPoint" | "speed" | "volume" | "opacity";

/** The video's picture settings (its position and size are changed with the mouse in the preview). */
const pictureSectionHtml = () => `
  <section class="prop-section">
    <h3>Appearance</h3>
    <label class="field field-slider"><span>Opacity <b data-role="opacity-label"></b></span>
      <input type="range" class="slider" data-field="opacity" min="0" max="1" step="0.01" /></label>
  </section>`;

/** Send an edited field to the right editing rule. */
function applyField(clipId: string, field: Field, value: number): void {
  const clip = getState().clips.find((c) => c.id === clipId);
  if (!clip) return;
  if (field === "start") moveClipTo(clipId, clip.track, value);
  else if (field === "duration") trimClipEdge(clipId, "out", clip.inPoint + value * clip.speed);
  else if (field === "inPoint") trimClipEdge(clipId, "in", value);
  else if (field === "outPoint") trimClipEdge(clipId, "out", value);
  else if (field === "opacity") updateVideoTransform(clipId, { opacity: value });
  else updateClip(clipId, { [field]: value });
}

/** Right-hand panel: shows details and controls for whatever is selected. */
export function mountProperties(root: HTMLElement): void {
  root.innerHTML = `
    <div class="panel-header"><h2>Properties</h2></div>
    <div class="panel-body properties-body"></div>
  `;
  const body = query(root, ".properties-body");
  let renderedKey = "";

  const sourceSection = (asset: MediaAsset) => `
    <section class="prop-section">
      <h3>Source</h3>
      <dl class="prop-list">
        <dt>Resolution</dt><dd>${asset.width} × ${asset.height}</dd>
        ${asset.kind === "image" ? "" : `<dt>Length</dt><dd>${formatTime(asset.duration)}</dd>`}
        <dt>Size</dt><dd>${formatBytes(asset.size)}</dd>
        <dt>Path</dt><dd class="prop-path" title="${escapeHtml(asset.path)}">${escapeHtml(asset.path)}</dd>
      </dl>
    </section>`;

  const renderEmpty = () => {
    const { clips } = getState();
    const canvas = canvasSize();
    body.innerHTML = `
      <div class="empty-state">
        <p>Nothing selected</p>
        <span>Select a clip on the timeline or in the preview to edit it.</span>
      </div>
      <section class="prop-section">
        <h3>Project</h3>
        <dl class="prop-list">
          <dt>Canvas</dt><dd>${canvas.width} × ${canvas.height}</dd>
          <dt>Clips</dt><dd>${clips.length}</dd>
          <dt>Length</dt><dd>${formatTime(totalDuration(clips))}</dd>
        </dl>
      </section>`;
  };

  const renderAsset = (asset: MediaAsset) => {
    body.innerHTML = `<div class="prop-title">${escapeHtml(asset.name)}</div>${sourceSection(asset)}`;
  };

  const renderClip = (clipId: string) => {
    const { clips, assets } = getState();
    const clip = clips.find((c) => c.id === clipId);
    const asset = clip && assets.find((a) => a.id === clip.assetId);
    if (!clip || (clip.kind !== "text" && clip.kind !== "shape" && !asset)) return renderEmpty();

    if (clip.kind === "text" || clip.kind === "shape" || clip.kind === "image") {
      // Text and pictures: timing, then their own blocks (text, position, animation).
      body.innerHTML = `
        <div class="prop-title">${clip.kind === "text" ? "Text" : clip.kind === "shape" ? "Shape" : escapeHtml(asset?.name ?? "Picture")}</div>
  ${overlaySectionsHtml(clip)}
        ${asset ? sourceSection(asset) : ""}`;
      bindOverlaySections(body, clipId);
      bindMotionSection(body, clipId);
      bindFields(clipId);
      refreshClipValues(clipId);
      return;
    }
    if (!asset) return renderEmpty();

    // A video, or a detached sound (which is the sound of a video, with no picture).
    const isSound = clip.kind === "audio";
    body.innerHTML = `
      <div class="prop-title">${escapeHtml(asset.name)}${isSound ? " <span class=\"prop-tag\">sound</span>" : ""}</div>
      <section class="prop-section">
        <h3>Playback</h3>
        <label class="field field-slider"><span>Speed <b data-role="speed-label"></b></span>
          <input type="range" class="slider" data-field="speed" min="${MIN_SPEED}" max="${MAX_SPEED}" step="0.05" /></label>
        <label class="field field-slider"><span>Volume <b data-role="volume-label"></b></span>
          <input type="range" class="slider" data-field="volume" min="0" max="1" step="0.01" /></label>
      </section>
      ${isSound ? "" : pictureSectionHtml() + motionSectionHtml(clip)}
      ${audioSectionHtml(clip, asset.hasAudio)}
      ${sourceSection(asset)}`;

    bindAudioSection(body, clipId);
    if (!isSound) bindMotionSection(body, clipId);
    bindFields(clipId);
    refreshClipValues(clipId);
  };

  /** Make the timing / speed / volume controls edit the clip. */
  const bindFields = (clipId: string) => {
    body.querySelectorAll<HTMLInputElement>("[data-field]").forEach((input) => {
      const field = input.dataset.field as Field;
      const eventName = input.type === "range" ? "input" : "change";
      input.addEventListener(eventName, () => {
        const value = Number(input.value);
        if (Number.isFinite(value)) applyField(clipId, field, value);
      });
    });
  };

  /** Update numbers in place so a slider being dragged is never rebuilt under the mouse. */
  const refreshClipValues = (clipId: string) => {
    const clip = getState().clips.find((c) => c.id === clipId);
    if (!clip) return;
    const values: Record<Field, number> = {
      start: clip.start,
      duration: clipDuration(clip),
      inPoint: clip.inPoint,
      outPoint: clip.outPoint,
      speed: clip.speed,
      volume: clip.volume,
      opacity: clip.transform?.opacity ?? 1,
    };
    body.querySelectorAll<HTMLInputElement>("[data-field]").forEach((input) => {
      const value = values[input.dataset.field as Field];
      if (document.activeElement !== input) input.value = String(Number(value.toFixed(3)));
    });
    const set = (role: string, text: string) => {
      const el = body.querySelector(`[data-role="${role}"]`);
      if (el) el.textContent = text;
    };
    refreshAudioSection(body, clip);
    refreshMotionSection(body, clip);
    if (clip.overlay) refreshOverlaySections(body, clip);
    set("length", formatTime(clipDuration(clip)));
    set("speed-label", `${clip.speed.toFixed(2)}×`);
    set("volume-label", `${Math.round(clip.volume * 100)}%`);
    set("opacity-label", `${Math.round((clip.transform?.opacity ?? 1) * 100)}%`);
  };

  const render = () => {
    const { selectedClipId, selectedAssetId, assets, clips } = getState();
    // The panel is rebuilt when the selection changes, or when a video's sound is detached / restored.
    const detached = clips.find((c) => c.id === selectedClipId)?.audioDetached ?? false;
    const key = `${selectedClipId ?? ""}|${selectedAssetId ?? ""}|${detached}`;
    if (key === renderedKey && selectedClipId) return refreshClipValues(selectedClipId);
    renderedKey = key;

    const asset = assets.find((a) => a.id === selectedAssetId);
    if (selectedClipId) renderClip(selectedClipId);
    else if (asset) renderAsset(asset);
    else renderEmpty();
    makeSectionsCollapsible(body); // every block can be minimized
  };

  subscribe(["selectedClipId", "selectedAssetId", "assets", "clips", "canvas"], render);
  // The Motion button depends on whether the playhead is on the clip, so it follows the playhead too.
  subscribe(["playhead"], () => {
    const clip = getState().clips.find((c) => c.id === getState().selectedClipId);
    if (clip) refreshMotionSection(body, clip);
  });
  render();
}
