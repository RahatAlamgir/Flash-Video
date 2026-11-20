import { ANIMATION_KINDS, ANIMATION_LABELS } from "../overlay/animation";
import { canvasSize } from "../overlay/frame";
import { getState } from "../state/store";
import { SHAPE_KINDS, SHAPE_LABELS } from "../overlay/shapeRenderer";
import { FONT_FAMILIES } from "../overlay/textRenderer";
import { updateOverlay, type OverlayPatch } from "../services/overlayEditor";
import type { Clip } from "../types";
import { motionSectionHtml } from "./motionSection";

/**
 * The Properties blocks for text and picture clips: the text itself, where it sits,
 * how it looks and how it animates. Each control is tied to a setting by `data-ov="path"`,
 * e.g. `data-ov="text.fontSize"`. Fractions are shown as percentages (`data-percent`).
 */

const select = (path: string, options: [string, string][]) =>
  `<select class="input" data-ov="${path}">${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select>`;

const number = (path: string, attrs: string, percent = false) =>
  `<input type="number" class="input" data-ov="${path}" ${percent ? 'data-percent="1"' : ""} ${attrs} />`;

const check = (path: string, label: string) =>
  `<label class="check"><input type="checkbox" data-ov="${path}" /><span>${label}</span></label>`;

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
      <label class="field"><span>Colour</span><input type="color" class="color-input" data-ov="text.color" /></label>
      <label class="field"><span>Align</span>
        ${select("text.align", [["left", "Left"], ["center", "Centre"], ["right", "Right"]])}</label>
      <div class="check-row">${check("text.bold", "Bold")}${check("text.italic", "Italic")}</div>
      ${check("text.outline", "Outline")}
      ${check("text.background", "Background box")}
      <label class="field"><span>Box colour</span><input type="color" class="color-input" data-ov="text.backgroundColor" /></label>
    </section>`;
}

function shapeSection(): string {
  return `
    <section class="prop-section">
      <h3>Shape</h3>
      <label class="field"><span>Shape</span>${select("shape.kind", SHAPE_KINDS.map((k) => [k, SHAPE_LABELS[k]]))}</label>
      <label class="field"><span>Fill</span><input type="color" class="color-input" data-ov="shape.fillColor" /></label>
      ${check("shape.border", "Border")}
      <div data-border-only hidden>
        <label class="field"><span>Border colour</span><input type="color" class="color-input" data-ov="shape.borderColor" /></label>
        <label class="field"><span>Thickness %</span>${number("shape.borderWidth", 'min="0.1" max="20" step="0.1"', true)}</label>
        <label class="field field-slider"><span>Border opacity <b data-ov-label="shape.borderOpacity"></b></span>
          <input type="range" class="slider" data-ov="shape.borderOpacity" min="0" max="1" step="0.01" /></label>
      </div>
    </section>`;
}

/** Position and size are changed with the mouse in the preview, so only opacity is here. */
function opacitySection(isShape: boolean): string {
  // A shape's opacity is its fill only: the border has its own, so the two never change each other.
  return `
    <section class="prop-section">
      <h3>Appearance</h3>
      <label class="field field-slider"><span>${isShape ? "Fill opacity" : "Opacity"} <b data-ov-label="opacity"></b></span>
        <input type="range" class="slider" data-ov="opacity" min="0" max="1" step="0.01" /></label>
    </section>`;
}

function animationSection(clip: Clip): string {
  // Minimized while no animation is set; opens by itself on a clip that uses one.
  const a = clip.overlay?.animation;
  const inUse = !!a && (a.inKind !== "none" || a.outKind !== "none");
  return `
    <section class="prop-section" data-collapse="${inUse ? "open" : "closed"}">
      <h3>Animation</h3>
      <label class="field"><span>Enter</span>${select("animation.inKind", animationOptions("in"))}</label>
      <label class="field"><span>Seconds</span>${number("animation.inDuration", 'min="0" step="0.1"')}</label>
      <label class="field"><span>Exit</span>${select("animation.outKind", animationOptions("out"))}</label>
      <label class="field"><span>Seconds</span>${number("animation.outDuration", 'min="0" step="0.1"')}</label>
    </section>`;
}

/** The overlay blocks (everything except timing and source info, which Properties adds). */
export function overlaySectionsHtml(clip: Clip): string {
  const isText = clip.kind === "text";
  return `${isText ? textSection() : ""}${clip.kind === "shape" ? shapeSection() : ""}${opacitySection(clip.kind === "shape")}${motionSectionHtml(clip)}${animationSection(clip)}`;
}

/** Read a setting out of an overlay by its path, e.g. "text.fontSize". */
function readPath(clip: Clip, path: string): unknown {
  // "height" isn't stored: a picture's height follows from its width and its own shape.
  if (path === "height" && clip.overlay) {
    const canvas = canvasSize();
    return (clip.overlay.width * canvas.width) / (clip.overlay.aspect * canvas.height);
  }
  return path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | null)?.[key], clip.overlay);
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
      } else value = input.value;

      if (path === "height") {
        // Typing a height changes the picture's shape (its width stays).
        const overlay = getState().clips.find((c) => c.id === clipId)?.overlay;
        const canvas = canvasSize();
        if (overlay && Number(value) > 0) updateOverlay(clipId, { aspect: (overlay.width * canvas.width) / (Number(value) * canvas.height) });
        return;
      }
      updateOverlay(clipId, patchFor(path, value));
    });
  });
}

/** Show the clip's current settings (skips a control the user is typing in). */
export function refreshOverlaySections(root: HTMLElement, clip: Clip): void {
  // The border's own settings only appear while the border is on.
  root.querySelectorAll<HTMLElement>("[data-border-only]").forEach((el) => (el.hidden = !clip.overlay?.shape?.border));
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
