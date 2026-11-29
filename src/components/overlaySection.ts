import { ANIMATION_KINDS, ANIMATION_LABELS } from "../overlay/animation";
import { canvasSize } from "../overlay/frame";
import { shapeIcon, SHAPE_KINDS, SHAPE_LABELS } from "../overlay/shapeRenderer";
import { getState } from "../state/store";
import { FONT_FAMILIES } from "../overlay/textRenderer";
import { changeAtPlayhead, localTimeOf, type KeyPatch } from "../services/keyframes";
import { motionAt } from "../overlay/motion";
import { updateOverlay, type OverlayPatch } from "../services/overlayEditor";
import { updateVideoTransform, type TransformPatch } from "../services/videoEditor";
import type { Clip } from "../types";
import { icons } from "../ui/icons";
import { wrapBlock, type BlockId } from "./blocks";
import { bindCutout, cutoutHtml, refreshCutout } from "./cutoutSection";
import { motionSectionHtml } from "./motionSection";

/**
 * The Properties blocks for text, shape, picture and video clips: the text itself, the shape, how it looks
 * (opacity, turn, crop, clean-up, shadow, glow) and how it animates. Each control is tied to a setting by
 * `data-ov="path"`, e.g. `data-ov="text.fontSize"`. Fractions are shown as percentages (`data-percent`).
 * A video's settings live in its `transform`, the others' in their `overlay`; the paths they share
 * (opacity, rotation, crop, animation, effects) are written the same way, so the same controls serve both.
 *   - `data-ov-choice="path" data-value="x"`  a button that sets the setting to x (one of a group)
 *   - `data-ov-toggle="path"`                 a button that switches a yes/no setting
 *   - `data-ov-set='{...}'`                   a button that applies a set of settings at once (a preset)
 *   - `data-when="path"`                      a block that only shows while that yes/no setting is on
 */

/** The settings the controls edit: a video's picture settings, or the overlay of text / picture / shape clips. */
const settingsOf = (clip: Clip): unknown => (clip.kind === "video" ? clip.transform : clip.overlay);

/** What a keyframe holds besides position and size: with keyframes these are changed at the playhead, not for good. */
const KEYED_SETTINGS = ["opacity", "rotation", "crop"] as const;
/** The controls for those, by path. */
const KEYED_PATHS = ["opacity", "rotation", "crop.left", "crop.top", "crop.right", "crop.bottom"];
/** Shadow and glow strength are in the keyframes too (colours and sizes stay fixed), and so is a video's picture clean-up. */
const KEYED_NESTED: Record<string, string[]> = {
  effects: ["shadowOpacity", "glowOpacity"],
  enhance: ["sharpen", "brightness", "contrast", "saturation"],
};
const isKeyed = (clip: Clip, path: string): boolean => {
  if (clip.keyframes.length === 0) return false;
  const [group, name] = path.split(".");
  return KEYED_PATHS.includes(path) || (!!name && !!KEYED_NESTED[group]?.includes(name) && (group === "effects" || clip.kind === "video"));
};

/** Apply a change to whichever kind of clip it is. */
function updateSettings(clipId: string, patch: unknown): void {
  const clip = getState().clips.find((c) => c.id === clipId);
  let rest = patch as Record<string, unknown>;

  // A clip with keyframes: opacity, turn and crop belong to the keyframes, so the change makes (or edits) one at the playhead.
  if (clip && clip.keyframes.length > 0) {
    const keyPatch: Record<string, unknown> = {};
    rest = { ...rest };
    for (const name of KEYED_SETTINGS) {
      if (name in rest) {
        keyPatch[name] = rest[name];
        delete rest[name];
      }
    }
    // shadow / glow strength and (videos) clean-up values live in the keyframes too
    for (const [group, names] of Object.entries(KEYED_NESTED)) {
      const part = rest[group] as Record<string, unknown> | undefined;
      if (!part || (group === "enhance" && clip.kind !== "video")) continue;
      const others = { ...part };
      for (const name of names) {
        if (name in part) {
          keyPatch[name] = part[name];
          delete others[name];
        }
      }
      if (Object.keys(others).length > 0) rest[group] = others;
      else delete rest[group];
    }
    if (Object.keys(keyPatch).length > 0) changeAtPlayhead(clipId, keyPatch as KeyPatch);
    if (Object.keys(rest).length === 0) return;
  }

  if (clip?.kind === "video") updateVideoTransform(clipId, rest as TransformPatch);
  else updateOverlay(clipId, rest as OverlayPatch);
}

const select = (path: string, options: [string, string][]) =>
  `<select class="input" data-ov="${path}">${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select>`;

const number = (path: string, attrs: string, percent = false) =>
  `<input type="number" class="input" data-ov="${path}" ${percent ? 'data-percent="1"' : ""} ${attrs} />`;

const check = (path: string, label: string) =>
  `<label class="check"><input type="checkbox" data-ov="${path}" /><span>${label}</span></label>`;

const color = (path: string, label: string) =>
  `<label class="field"><span>${label}</span><input type="color" class="color-input" data-ov="${path}" /></label>`;

const slider = (path: string, label: string, min: number, max: number, step: number) =>
  `<label class="field field-slider"><span>${label} <b data-ov-label="${path}"></b></span>
    <input type="range" class="slider" data-ov="${path}" min="${min}" max="${max}" step="${step}" /></label>`;

/** A button of a group where exactly one is chosen. */
const choice = (path: string, value: string, content: string, title: string) =>
  `<button type="button" class="seg-btn" data-ov-choice="${path}" data-value="${value}" title="${title}">${content}</button>`;

/** A button that switches something on or off. */
const toggle = (path: string, content: string, title: string) =>
  `<button type="button" class="seg-btn" data-ov-toggle="${path}" title="${title}">${content}</button>`;

function animationOptions(which: "in" | "out"): [string, string][] {
  return ANIMATION_KINDS.map((kind) => [kind, ANIMATION_LABELS[kind][which]]);
}

function textSection(): string {
  return `
    <section class="prop-section">
      <h3>Text</h3>
      <textarea class="input text-input" data-ov="text.text" rows="3" placeholder="Type your text"></textarea>
      <label class="field"><span>Font</span>
        ${select("text.fontFamily", FONT_FAMILIES.map((f) => [f, f]))}</label>
      <label class="field"><span>Size %</span>${number("text.fontSize", 'min="1" max="50" step="0.5"', true)}</label>
      <div class="field"><span>Style</span>
        <div class="seg-row">
          <div class="seg">${toggle("text.bold", "<b>B</b>", "Bold")}${toggle("text.italic", "<i>I</i>", "Italic")}</div>
          <div class="seg">
            ${choice("text.align", "left", icons.alignLeft, "Align left")}
            ${choice("text.align", "center", icons.alignCenter, "Align centre")}
            ${choice("text.align", "right", icons.alignRight, "Align right")}
          </div>
        </div>
      </div>
      ${color("text.color", "Colour")}
      ${check("text.outline", "Outline")}
      ${check("text.background", "Background box")}
      <div data-when="text.background">${color("text.backgroundColor", "Box colour")}</div>
    </section>`;
}

/** Small pictures of each shape for the picker. Drawn once, with the same code the shapes themselves use. */
function shapeSection(): string {
  const picker = SHAPE_KINDS.map((kind) =>
    choice("shape.kind", kind, `<img src="${shapeIcon(kind, "#c6cddd")}" width="22" height="22" alt="" draggable="false" />`, SHAPE_LABELS[kind]),
  ).join("");
  return `
    <section class="prop-section">
      <h3>Shape</h3>
      <div class="shape-grid">${picker}</div>
      ${color("shape.fillColor", "Fill")}
      ${slider("shape.fillOpacity", "Fill opacity", 0, 1, 0.01)}
      ${check("shape.border", "Border")}
      <div data-when="shape.border">
        ${color("shape.borderColor", "Border colour")}
        <label class="field"><span>Thickness %</span>${number("shape.borderWidth", 'min="0.1" max="20" step="0.1"', true)}</label>
        ${slider("shape.borderOpacity", "Border opacity", 0, 1, 0.01)}
      </div>
    </section>`;
}

/** Position and size are changed with the mouse in the preview, so only opacity and turn are here. */
function appearanceSection(): string {
  return `
    <section class="prop-section">
      <h3>Appearance</h3>
      ${slider("opacity", "Opacity", 0, 1, 0.01)}
      <label class="field"><span>Rotation °</span>${number("rotation", 'min="-1440" max="1440" step="1"')}</label>
      <p class="field-note">Turn it with the round handle above it in the preview (hold Shift to click onto 15° steps).</p>
    </section>`;
}

/** Remove one colour from a picture or video (a green screen). Opens by itself when it is on. */
function chromaSection(): string {
  return `
    <section class="prop-section">
      <h3>Remove background</h3>
      ${cutoutHtml()}
      <p class="cutout-title">Remove one colour</p>
      ${check("chroma.enabled", "Remove one colour (green screen)")}
      <div data-when="chroma.enabled">
        ${color("chroma.color", "Colour")}
        ${slider("chroma.similarity", "Range", 0, 1, 0.01)}
        ${slider("chroma.softness", "Soft edge", 0, 1, 0.01)}
        <p class="field-note">Click the colour box and use its eyedropper to take the colour from the picture. Everything close to it becomes see-through, so what is on the tracks below shows instead. Raise Range until the background is gone, and Soft edge to blend the border.</p>
      </div>
    </section>`;
}

/** Cut away the edges of a picture or video (they stay in the file; the cut is not drawn). Opens by itself when used. */
function cropSection(): string {
  return `
    <section class="prop-section">
      <h3>Crop</h3>
      ${slider("crop.left", "Left", 0, 0.9, 0.01)}
      ${slider("crop.top", "Top", 0, 0.9, 0.01)}
      ${slider("crop.right", "Right", 0, 0.9, 0.01)}
      ${slider("crop.bottom", "Bottom", 0, 0.9, 0.01)}
      <button type="button" class="btn btn-small" data-ov-set='{"crop":{"left":0,"top":0,"right":0,"bottom":0}}'>Reset crop</button>
    </section>`;
}

/** Clean-up for videos: noise, sharpness and colour. Opens by itself when something is changed. */
function enhanceSection(): string {
  return `
    <section class="prop-section">
      <h3>Enhance</h3>
      <p class="field-note">With keyframes, Sharpen, Brightness, Contrast and Colour are set at the playhead and change over time.</p>
      <label class="field"><span>Noise</span>
        <select class="input" data-ov="enhance.denoise" data-numeric="1">
          <option value="0">Off</option><option value="1">Light</option><option value="2">Medium</option><option value="3">Strong</option>
        </select></label>
      ${slider("enhance.sharpen", "Sharpen", 0, 1, 0.01)}
      ${slider("enhance.brightness", "Brightness", -0.5, 0.5, 0.01)}
      ${slider("enhance.contrast", "Contrast", 0.5, 1.5, 0.01)}
      ${slider("enhance.saturation", "Colour", 0, 2, 0.01)}
      ${check("enhance.smoothSlow", "Smooth slow motion")}
      <div class="btn-row">
        <button type="button" class="btn btn-small" data-ov-set='{"enhance":{"denoise":1,"sharpen":0.35,"contrast":1.08,"saturation":1.1}}'>Auto enhance</button>
        <button type="button" class="btn btn-small" data-ov-set='{"enhance":{"denoise":0,"sharpen":0,"brightness":0,"contrast":1,"saturation":1}}'>Reset</button>
      </div>
      <p class="field-note">Colour changes show here. Noise, sharpening and smooth slow motion are applied when you export (noise and smooth slow motion stay fixed).</p>
    </section>`;
}

/** Shadow and glow (text, shapes, pictures and videos). Opens by itself on an object that uses one. */
function effectsSection(): string {
  return `
    <section class="prop-section">
      <h3>Shadow and glow</h3>
      <p class="field-note">With keyframes, each Strength slider is set at the playhead, so shadow and glow can fade in and out.</p>
      ${check("effects.shadow", "Shadow")}
      <div data-when="effects.shadow">
        ${color("effects.shadowColor", "Colour")}
        ${slider("effects.shadowOpacity", "Strength", 0, 1, 0.01)}
        <label class="field"><span>Blur %</span>${number("effects.shadowBlur", 'min="0" max="15" step="0.1"', true)}</label>
        <label class="field"><span>Distance %</span>${number("effects.shadowDistance", 'min="0" max="15" step="0.1"', true)}</label>
        <label class="field"><span>Angle °</span>${number("effects.shadowAngle", 'min="0" max="360" step="5"')}</label>
      </div>
      ${check("effects.glow", "Glow")}
      <div data-when="effects.glow">
        ${color("effects.glowColor", "Colour")}
        ${slider("effects.glowOpacity", "Strength", 0, 1, 0.01)}
        <label class="field"><span>Size %</span>${number("effects.glowSize", 'min="0" max="15" step="0.1"', true)}</label>
      </div>
    </section>`;
}

function animationSection(clip: Clip): string {
  // For a video these are its transitions: fade a clip in or out, or slide / zoom it. Put the next clip on a track
  // above, overlapping the end of this one, and a fade makes a crossfade.
  return `
    <section class="prop-section">
      <h3>${clip.kind === "video" ? "Transitions" : "Animation"}</h3>
      <label class="field"><span>Enter</span>${select("animation.inKind", animationOptions("in"))}</label>
      <label class="field"><span>Seconds</span>${number("animation.inDuration", 'min="0" step="0.1"')}</label>
      <label class="field"><span>Exit</span>${select("animation.outKind", animationOptions("out"))}</label>
      <label class="field"><span>Seconds</span>${number("animation.outDuration", 'min="0" step="0.1"')}</label>
      ${clip.kind === "video" ? '<p class="field-note">For a crossfade, put the next video on a track above, overlapping the end of this one, and give it a Fade enter.</p>' : ""}
    </section>`;
}

/** The overlay blocks (everything except the title and source info, which Properties adds). */
export function overlaySectionsHtml(clip: Clip): string {
  const isText = clip.kind === "text";
  const isShape = clip.kind === "shape";
  const hasPicture = clip.kind === "image" || clip.kind === "video";
  // Text and shape settings are always there; the optional blocks only once the user added them (see blocks.ts).
  const block = (id: BlockId, html: string) => wrapBlock(clip, id, html);
  return [
    block("keyframes", motionSectionHtml(clip)), // keyframes first: they change everything below over time
    isText ? textSection() : "",
    isShape ? shapeSection() : "",
    block("appearance", appearanceSection()),
    hasPicture ? block("background", chromaSection()) : "",
    hasPicture ? block("crop", cropSection()) : "",
    clip.kind === "video" ? block("enhance", enhanceSection()) : "",
    block("effects", effectsSection()),
    block("transitions", animationSection(clip)),
  ].join("");
}

/** Read a setting out of an overlay by its path, e.g. "text.fontSize". */
function readPath(clip: Clip, path: string): unknown {
  // "height" isn't stored: a picture's height follows from its width and its own shape.
  if (path === "height" && clip.overlay) {
    const canvas = canvasSize();
    return (clip.overlay.width * canvas.width) / (clip.overlay.aspect * canvas.height);
  }
  // With keyframes, the things they hold show their value at the playhead.
  if (isKeyed(clip, path)) {
    const local = localTimeOf(clip);
    if (local !== null) {
      const moment = motionAt(clip, local);
      if (path.startsWith("crop.")) return moment.crop[path.slice(5) as keyof typeof moment.crop];
      if (path.includes(".") && !path.startsWith("crop.")) return moment[path.split(".")[1] as keyof typeof moment];
      return moment[path as "opacity" | "rotation"];
    }
  }
  return path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | null)?.[key], settingsOf(clip));
}

/** Turn "text.fontSize" + 12 into { text: { fontSize: 12 } }. */
function patchFor(path: string, value: unknown): OverlayPatch {
  const keys = path.split(".");
  const patch: Record<string, unknown> = {};
  let level = patch;
  keys.forEach((key, i) => {
    if (i === keys.length - 1) level[key] = value;
    else level = level[key] = {} as Record<string, unknown>;
  });
  return patch as OverlayPatch;
}

/** Make the controls edit the given clip. */
export function bindOverlaySections(root: HTMLElement, clipId: string): void {
  bindCutout(root, clipId);
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-ov]").forEach((input) => {
    const path = input.dataset.ov!;
    const live = input instanceof HTMLTextAreaElement || (input instanceof HTMLInputElement && ["range", "color"].includes(input.type));
    input.addEventListener(live ? "input" : "change", () => {
      let value: unknown;
      if (input instanceof HTMLInputElement && input.type === "checkbox") value = input.checked;
      else if (input instanceof HTMLInputElement && ["number", "range"].includes(input.type)) {
        const n = Number(input.value);
        if (!Number.isFinite(n)) return;
        value = input.dataset.percent ? n / 100 : n;
      } else if (input.dataset.numeric) value = Number(input.value);
      else value = input.value;


      updateSettings(clipId, patchFor(path, value));
    });
  });

  root.querySelectorAll<HTMLElement>("[data-ov-choice]").forEach((button) => {
    button.addEventListener("click", () => updateSettings(clipId, patchFor(button.dataset.ovChoice!, button.dataset.value)));
  });
  root.querySelectorAll<HTMLElement>("[data-ov-set]").forEach((button) => {
    button.addEventListener("click", () => updateSettings(clipId, JSON.parse(button.dataset.ovSet!)));
  });
  root.querySelectorAll<HTMLElement>("[data-ov-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const clip = getState().clips.find((c) => c.id === clipId);
      if (clip) updateSettings(clipId, patchFor(button.dataset.ovToggle!, !readPath(clip, button.dataset.ovToggle!)));
    });
  });
}

/** Show the clip's current settings (skips a control the user is typing in). */
export function refreshOverlaySections(root: HTMLElement, clip: Clip): void {
  refreshCutout(root, clip);
  // Blocks like the border's own settings only appear while their switch is on.
  root.querySelectorAll<HTMLElement>("[data-when]").forEach((el) => (el.hidden = !readPath(clip, el.dataset.when!)));
  root.querySelectorAll<HTMLElement>("[data-ov-choice]").forEach((button) => {
    button.classList.toggle("is-active", String(readPath(clip, button.dataset.ovChoice!)) === button.dataset.value);
  });
  root.querySelectorAll<HTMLElement>("[data-ov-toggle]").forEach((button) => {
    button.classList.toggle("is-active", Boolean(readPath(clip, button.dataset.ovToggle!)));
  });

  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-ov]").forEach((input) => {
    const value = readPath(clip, input.dataset.ov!);
    // sliders show their value as a percentage next to their name
    const label = root.querySelector(`[data-ov-label="${input.dataset.ov}"]`);
    if (label) label.textContent = `${Math.round(Number(value) * 100)}%`;
    if (document.activeElement === input) return;
    if (input instanceof HTMLInputElement && input.type === "checkbox") input.checked = Boolean(value);
    else if (typeof value === "number") input.value = String(Number((input.dataset.percent ? value * 100 : value).toFixed(2)));
    else input.value = String(value ?? "");
  });
}
