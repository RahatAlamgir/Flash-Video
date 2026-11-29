import { moveClipTo, trimClipEdge, updateClip } from "../services/editor";
import { changeAtPlayhead, localTimeOf } from "../services/keyframes";
import { motionAt } from "../overlay/motion";
import { canvasSize } from "../overlay/frame";
import { getState, subscribe } from "../state/store";
import { clipDuration, MAX_SPEED, MIN_SPEED, totalDuration } from "../state/timelineMath";
import type { ClipKind, MediaAsset } from "../types";
import { icons } from "../ui/icons";
import { escapeHtml, query } from "../utils/dom";
import { formatBytes, formatTime } from "../utils/format";
import { audioSectionHtml, bindAudioSection, refreshAudioSection } from "./audioSection";
import { makeSectionsCollapsible } from "./collapsible";
import { followCutoutJob } from "./cutoutSection";
import { hasHiddenBlocks, onBlocksChanged, shownBlocks, wrapBlock } from "./blocks";
import { bindMotionSection, motionSectionHtml, refreshMotionSection } from "./motionSection";
import { bindOverlaySections, overlaySectionsHtml, refreshOverlaySections } from "./overlaySection";

type Field = "start" | "duration" | "inPoint" | "outPoint" | "speed" | "volume";

const KIND_LABEL: Record<ClipKind, string> = { video: "Video", text: "Text", image: "Picture", shape: "Shape", audio: "Sound" };
const KIND_ICON: Record<ClipKind, string> = {
  video: icons.film,
  text: icons.text,
  image: icons.image,
  shape: icons.shape,
  audio: icons.sound,
};

/** The top of the panel: what kind of thing is selected, its name, and how long it lasts. */
const headHtml = (kind: ClipKind, name: string) => `
  <div class="prop-head">
    <span class="prop-head-icon prop-head-${kind}">${KIND_ICON[kind]}</span>
    <div class="prop-head-body">
      <div class="prop-head-name">${escapeHtml(name)}</div>
      <div class="prop-head-meta" data-role="head-meta">${KIND_LABEL[kind]}</div>
    </div>
  </div>`;

/** A reminder (only while there is something left to add) of how to add the optional blocks. */
const hintHtml = (clip: import("../types").Clip) =>
  hasHiddenBlocks(clip) ? '<p class="field-note prop-hint">Right-click the clip (on the canvas or the timeline) and choose Add property.</p>' : "";

/** The volume to show: with keyframes, the volume at the playhead. */
function shownVolume(clip: import("../types").Clip): number {
  const local = localTimeOf(clip);
  return clip.keyframes.length > 0 && local !== null ? motionAt(clip, local).volume : clip.volume;
}

/** Send an edited field to the right editing rule. */
function applyField(clipId: string, field: Field, value: number): void {
  const clip = getState().clips.find((c) => c.id === clipId);
  if (!clip) return;
  if (field === "start") moveClipTo(clipId, clip.track, value);
  else if (field === "duration") trimClipEdge(clipId, "out", clip.inPoint + value * clip.speed);
  else if (field === "inPoint") trimClipEdge(clipId, "in", value);
  else if (field === "outPoint") trimClipEdge(clipId, "out", value);
  else if (field === "volume" && changeAtPlayhead(clipId, { volume: value })) {
    // (with keyframes the volume slider makes a keyframe at the playhead instead of changing the fixed volume)
  } else updateClip(clipId, { [field]: value });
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
        ${asset.kind === "audio" ? "" : `<dt>Resolution</dt><dd>${asset.width} × ${asset.height}</dd>`}
        ${asset.fps > 0 ? `<dt>Frame rate</dt><dd>${Number(asset.fps.toFixed(2))} fps</dd>` : ""}
        ${asset.kind === "image" ? "" : `<dt>Length</dt><dd>${formatTime(asset.duration)}</dd>`}
        <dt>Size</dt><dd>${formatBytes(asset.size)}</dd>
        ${asset.preview === "ready" ? "" : `<dt>Preview</dt><dd>${asset.preview === "making" ? "Being prepared..." : "Could not be made"}</dd>`}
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
    body.innerHTML = `${headHtml(asset.kind === "image" ? "image" : asset.kind === "audio" ? "audio" : "video", asset.name)}${sourceSection(asset)}`;
  };

  const renderClip = (clipId: string) => {
    const { clips, assets } = getState();
    const clip = clips.find((c) => c.id === clipId);
    const asset = clip && assets.find((a) => a.id === clip.assetId);
    if (!clip || (clip.kind !== "text" && clip.kind !== "shape" && !asset)) return renderEmpty();

    if (clip.kind === "text" || clip.kind === "shape" || clip.kind === "image") {
      // Text, shapes and pictures: their own blocks (text / shape, look, motion, animation).
      body.innerHTML = `
        ${headHtml(clip.kind, clip.kind === "image" ? (asset?.name ?? "Picture") : KIND_LABEL[clip.kind])}
        ${hintHtml(clip)}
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
      ${headHtml(clip.kind, asset.name)}
      ${hintHtml(clip)}
      <section class="prop-section">
        <h3>Playback</h3>
        <label class="field field-slider"><span>Speed <b data-role="speed-label"></b></span>
          <input type="range" class="slider" data-field="speed" min="${MIN_SPEED}" max="${MAX_SPEED}" step="0.05" /></label>
        <label class="field field-slider"><span>Volume <b data-role="volume-label"></b></span>
          <input type="range" class="slider" data-field="volume" min="0" max="1" step="0.01" /></label>
      </section>
      ${isSound ? wrapBlock(clip, "keyframes", motionSectionHtml(clip)) : overlaySectionsHtml(clip)}
      ${audioSectionHtml(clip, asset.hasAudio)}
      ${sourceSection(asset)}`;

    bindAudioSection(body, clipId);
    if (!isSound) bindOverlaySections(body, clipId); // a video's look: opacity, turn, crop, clean-up, shadow, transitions
    bindMotionSection(body, clipId);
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
      volume: shownVolume(clip),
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
    if (clip.overlay || clip.transform) refreshOverlaySections(body, clip);
    set("length", formatTime(clipDuration(clip)));
    set("head-meta", `${KIND_LABEL[clip.kind]} · ${formatTime(clipDuration(clip))}`);
    set("speed-label", `${clip.speed.toFixed(2)}×`);
    set("volume-label", `${Math.round(shownVolume(clip) * 100)}%`);
  };

  const render = () => {
    const { selectedClipId, selectedAssetId, assets, clips } = getState();
    // The panel is rebuilt when the selection changes, or when a video's sound is detached / restored.
    const detached = clips.find((c) => c.id === selectedClipId)?.audioDetached ?? false;
    // (and when the optional blocks shown for the clip change: added, removed, or one starts being used)
    const selected = clips.find((c) => c.id === selectedClipId);
    const shown = selected ? shownBlocks(selected).join(",") : "";
    const key = `${selectedClipId ?? ""}|${selectedAssetId ?? ""}|${detached}|${shown}`;
    if (key === renderedKey && selectedClipId) return refreshClipValues(selectedClipId);
    renderedKey = key;

    const asset = assets.find((a) => a.id === selectedAssetId);
    if (selectedClipId) renderClip(selectedClipId);
    else if (asset) renderAsset(asset);
    else renderEmpty();
    makeSectionsCollapsible(body); // every block can be minimized
  };

  subscribe(["selectedClipId", "selectedAssetId", "assets", "clips", "canvas"], render);
  onBlocksChanged(render);
  // (the AI cut-out shows its progress in the panel)
  followCutoutJob(() => {
    const id = getState().selectedClipId;
    if (id) refreshClipValues(id);
  });

  // The Motion button depends on whether the playhead is on the clip, so it follows the playhead too.
  subscribe(["playhead"], () => {
    const clip = getState().clips.find((c) => c.id === getState().selectedClipId);
    if (!clip) return;
    refreshMotionSection(body, clip);
    // with keyframes the sliders show their value at the playhead
    if (clip.keyframes.length > 0) {
      if (clip.overlay || clip.transform) refreshOverlaySections(body, clip);
      refreshClipValues(clip.id);
    }
  });
  render();
}
