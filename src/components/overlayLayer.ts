import { animationAt } from "../overlay/animation";
import { cropClipPath, pointOnPicture, visibleBox } from "../overlay/geometry";
import { renderImageBitmap } from "../overlay/imageRenderer";
import { keyedPicture } from "../overlay/chromaKey";
import { motionAt } from "../overlay/motion";
import { renderShapeBitmap } from "../overlay/shapeRenderer";
import { renderTextBitmap } from "../overlay/textRenderer";
import { selectClip } from "../services/editor";
import { loadImage, peekImage } from "../services/imageCache";
import { beginOverlayDrag, type HandleId } from "../services/overlayDrag";
import { getState, subscribe } from "../state/store";
import { clipDuration, clipEnd } from "../state/timelineMath";
import type { ChromaKey, Clip, Crop, EffectsStyle, MediaAsset } from "../types";
import { showCanvasObjectMenu } from "./contextMenus";

/**
 * Draws text and pictures over the video in the preview, applies their animations, and
 * shows the box with handles for the selected one so it can be moved and resized with the mouse.
 *
 *  - `frame`      the clipped picture area (the overlays live here)
 *  - `selection`  sits on top, not clipped, so handles at the edges stay visible
 */

interface Drawn {
  element: HTMLElement;
  /** Changes when the picture has to be redrawn (new text, new size...). */
  key: string;
  /** Text only: the size of the drawn text box, in frame pixels. */
  boxWidth: number;
  boxHeight: number;
}

const HANDLES: HandleId[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w", "rot"];
const TEXT_HANDLES = new Set<HandleId>(["nw", "ne", "se", "sw", "e", "w"]);
const CORNER_HANDLES = new Set<HandleId>(["nw", "ne", "se", "sw"]);

/** Video clips showing at `playhead`. */
function activeVideos(clips: Clip[], playhead: number): Clip[] {
  return clips.filter((c) => c.kind === "video" && c.transform && playhead >= c.start && playhead < clipEnd(c));
}

/** Where a video's picture is in the frame, in frame pixels (x, y = its centre). */
function pictureRect(clip: Clip, asset: MediaAsset, frameW: number, frameH: number, playhead: number) {
  const move = clip.transform!;
  const motion = motionAt(clip, playhead - clip.start); // where its keyframes have put it right now
  const fit = Math.min(frameW / asset.width, frameH / asset.height) * move.scale * motion.scale;
  return { x: motion.x * frameW, y: motion.y * frameH, width: asset.width * fit, height: asset.height * fit };
}

/** The picture to show: its AI cut-out (a PNG with a transparent background) if it has one, else the file. */
const pictureUrl = (clip: Clip, asset: MediaAsset): string => clip.overlay?.cutout?.url ?? asset.url;

/** What a picture's drawn element depends on: its file, and (when it has effects) how it is drawn. */
function imageEffectsKey(clip: Clip, asset: MediaAsset, fx: EffectsStyle, frameW: number, frameH: number, ratio: number): string {
  const o = clip.overlay!;
  return JSON.stringify(["picture+effects", pictureUrl(clip, asset), fx, o.chroma, o.width, o.aspect, o.crop, frameW, frameH, ratio]);
}

/** A picture is drawn on a canvas (instead of shown directly) when it has a shadow, a glow or its background removed. */
const drawnOnCanvas = (o: { effects: EffectsStyle; chroma: ChromaKey }): boolean => o.effects.shadow || o.effects.glow || o.chroma.enabled;

/** The shadow and glow as they are right now: with keyframes their strength follows them (in steps, so it is not redrawn every frame). */
function shownEffects(clip: Clip, playhead: number): EffectsStyle {
  const effects = clip.overlay!.effects;
  if (clip.keyframes.length === 0) return effects;
  const motion = motionAt(clip, playhead - clip.start);
  const step = (v: number) => Math.round(v * 20) / 20;
  return { ...effects, shadowOpacity: step(motion.shadowOpacity), glowOpacity: step(motion.glowOpacity) };
}

function imageKey(clip: Clip, asset: MediaAsset | undefined, fx: EffectsStyle, frameW: number, frameH: number): string {
  if (!asset) return "";
  const o = clip.overlay!;
  const withEffects = drawnOnCanvas(o) && peekImage(pictureUrl(clip, asset));
  return withEffects ? imageEffectsKey(clip, asset, fx, frameW, frameH, window.devicePixelRatio || 1) : pictureUrl(clip, asset);
}

export function mountOverlayLayer(frame: HTMLElement, selection: HTMLElement): void {
  const drawn = new Map<string, Drawn>();

  // The box with handles, and the centre guide lines shown while snapping.
  const box = document.createElement("div");
  box.className = "sel-box";
  box.hidden = true;
  box.innerHTML = HANDLES.map((h) => `<span class="sel-handle sel-handle-${h}" data-handle="${h}"></span>`).join("");
  const guideV = document.createElement("div");
  guideV.className = "guide guide-v";
  const guideH = document.createElement("div");
  guideH.className = "guide guide-h";
  selection.append(guideV, guideH, box);

  // Where each guide line goes is a fraction of the frame (0 = left / top border, 0.5 = centre, 1 = right / bottom border).
  const showGuides = (vertical: number | null, horizontal: number | null) => {
    guideV.classList.toggle("is-on", vertical !== null);
    guideH.classList.toggle("is-on", horizontal !== null);
    if (vertical !== null) guideV.style.left = `${vertical * 100}%`;
    if (horizontal !== null) guideH.style.top = `${horizontal * 100}%`;
  };

  /** The top video whose picture is under this screen position, if any. */
  const videoUnder = (clientX: number, clientY: number): Clip | undefined => {
    const bounds = frame.getBoundingClientRect();
    const px = clientX - bounds.left;
    const py = clientY - bounds.top;
    const { clips, assets, playhead } = getState();
    return activeVideos(clips, playhead)
      .sort((a, b) => b.track - a.track)
      .find((clip) => {
        const asset = assets.find((a) => a.id === clip.assetId);
        if (!asset) return false;
        const r = pictureRect(clip, asset, bounds.width, bounds.height, playhead);
        const shown = motionAt(clip, playhead - clip.start);
        return pointOnPicture(px, py, r, shown.crop, shown.rotation);
      });
  };

  // Right-click on a video opens its menu. (Text and pictures open theirs themselves.)
  frame.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const hit = videoUnder(event.clientX, event.clientY);
    if (hit) showCanvasObjectMenu(event.clientX, event.clientY, hit.id);
  });

  // Clicking a video in the preview selects it (the top one under the mouse); drag to move it.
  // Clicking empty black space clears the selection. Text and pictures stop this event themselves.
  frame.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const hit = videoUnder(event.clientX, event.clientY);
    if (hit) {
      selectClip(hit.id);
      beginOverlayDrag(hit.id, "move", event, frame, showGuides);
    } else {
      selectClip(null);
    }
  });

  // Clicking a handle must not play/pause the video behind it.
  box.addEventListener("click", (event) => event.stopPropagation());
  box.addEventListener("pointerdown", (event) => {
    const handle = (event.target as HTMLElement).dataset.handle as HandleId | undefined;
    const id = getState().selectedClipId;
    if (handle && id) beginOverlayDrag(id, handle, event, frame, showGuides);
  });

  /** Make the picture (canvas for text, <img> for pictures) for a clip. */
  const draw = (clip: Clip, fx: EffectsStyle, frameW: number, frameH: number, assets: MediaAsset[]): Drawn | null => {
    const overlay = clip.overlay!;
    if (clip.kind === "text" && overlay.text) {
      const ratio = window.devicePixelRatio || 1;
      const bitmap = renderTextBitmap(overlay.text, overlay.width, frameW, frameH, ratio, fx);
      bitmap.canvas.style.width = `${bitmap.canvasWidth}px`;
      bitmap.canvas.style.height = `${bitmap.canvasHeight}px`;
      return {
        element: bitmap.canvas,
        key: JSON.stringify([overlay.text, fx, overlay.width, frameW, frameH, ratio]),
        boxWidth: bitmap.width,
        boxHeight: bitmap.height,
      };
    }
    if (clip.kind === "shape" && overlay.shape) {
      const ratio = window.devicePixelRatio || 1;
      const bitmap = renderShapeBitmap(
        overlay.shape,
        overlay.width,
        overlay.aspect,
        frameW,
        frameH,
        ratio,
        overlay.shape.fillOpacity,
        fx,
      );
      bitmap.canvas.style.width = `${bitmap.canvasWidth}px`;
      bitmap.canvas.style.height = `${bitmap.canvasHeight}px`;
      return {
        element: bitmap.canvas,
        key: JSON.stringify([overlay.shape, fx, overlay.width, overlay.aspect, frameW, frameH, ratio]),
        boxWidth: bitmap.width,
        boxHeight: bitmap.height,
      };
    }
    const asset = assets.find((a) => a.id === clip.assetId);
    if (!asset) return null;

    // A picture with shadow / glow is drawn on a canvas (once its pixels are loaded); others are shown directly.
    if (drawnOnCanvas(overlay)) {
      const ready = peekImage(pictureUrl(clip, asset));
      if (ready) {
        const ratio = window.devicePixelRatio || 1;
        const bitmap = renderImageBitmap(overlay.chroma.enabled ? keyedPicture(pictureUrl(clip, asset), ready, overlay.chroma) : ready, overlay.width, overlay.aspect, frameW, frameH, ratio, overlay.crop, fx);
        bitmap.canvas.style.width = `${bitmap.canvasWidth}px`;
        bitmap.canvas.style.height = `${bitmap.canvasHeight}px`;
        return { element: bitmap.canvas, key: imageEffectsKey(clip, asset, fx, frameW, frameH, ratio), boxWidth: bitmap.width, boxHeight: bitmap.height };
      }
    }
    const image = document.createElement("img");
    image.src = pictureUrl(clip, asset);
    image.draggable = false;
    return { element: image, key: pictureUrl(clip, asset), boxWidth: 0, boxHeight: 0 };
  };

  const update = () => {
    const frameW = frame.clientWidth;
    const frameH = frame.clientHeight;
    if (!frameW || !frameH) return;
    const { clips, assets, playhead, selectedClipId } = getState();

    const active = clips.filter(
      (c) => c.kind !== "video" && c.overlay && playhead >= c.start && playhead < clipEnd(c),
    );

    // Forget overlays that are no longer on screen.
    for (const [id, item] of drawn) {
      if (!active.some((c) => c.id === id)) {
        item.element.remove();
        drawn.delete(id);
      }
    }

    let selectedBox: {
      x: number;
      y: number;
      width: number;
      height: number;
      rotation: number;
      crop: Crop | null;
      clip: Clip;
    } | null = null;

    for (const clip of active) {
      const overlay = clip.overlay!;
      const fx = shownEffects(clip, playhead);
      let item = drawn.get(clip.id);
      // A picture with shadow / glow is drawn from its loaded pixels: make sure they are loading, and draw again when ready.
      if (clip.kind === "image" && drawnOnCanvas(overlay)) {
        const file = assets.find((x) => x.id === clip.assetId);
        if (file && !peekImage(pictureUrl(clip, file))) void loadImage(pictureUrl(clip, file)).then(() => update(), () => undefined);
      }
      const wantedKey =
        clip.kind === "text"
          ? JSON.stringify([overlay.text, fx, overlay.width, frameW, frameH, window.devicePixelRatio || 1])
          : clip.kind === "shape"
            ? JSON.stringify([overlay.shape, fx, overlay.width, overlay.aspect, frameW, frameH, window.devicePixelRatio || 1])
            : imageKey(clip, assets.find((a) => a.id === clip.assetId), fx, frameW, frameH);

      if (!item || item.key !== wantedKey) {
        item?.element.remove();
        const fresh = draw(clip, fx, frameW, frameH, assets);
        if (!fresh) {
          drawn.delete(clip.id);
          continue;
        }
        fresh.element.classList.add("overlay-item");
        fresh.element.dataset.id = clip.id;
        fresh.element.addEventListener("pointerdown", (event) => {
          event.stopPropagation();
          selectClip(clip.id);
          beginOverlayDrag(clip.id, "move", event, frame, showGuides);
        });
        // Clicking an overlay must not play/pause the video behind it.
        fresh.element.addEventListener("click", (event) => event.stopPropagation());
        // Right-click: select it and open its menu.
        fresh.element.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          showCanvasObjectMenu(event.clientX, event.clientY, clip.id);
        });
        frame.appendChild(fresh.element);
        drawn.set(clip.id, fresh);
        item = fresh;
      }

      // A picture's height follows from its width and its own shape (so it never gets squashed).
      // Text and shapes are drawn as a picture of their own size; a picture is sized here.
      const drawnAsBitmap = clip.kind !== "image" || item.boxWidth > 0;
      const widthPx = drawnAsBitmap ? item.boxWidth : overlay.width * frameW;
      const heightPx = drawnAsBitmap ? item.boxHeight : widthPx / overlay.aspect;
      const look = animationAt(overlay.animation, playhead - clip.start, clipDuration(clip));
      const el = item.element;
      if (!drawnAsBitmap) {
        el.style.width = `${widthPx}px`;
        el.style.height = `${heightPx}px`;
      }
      const motion = motionAt(clip, playhead - clip.start); // where its keyframes have put it right now
      el.style.left = `${(motion.x + look.dx) * frameW}px`;
      el.style.top = `${(motion.y + look.dy) * frameH}px`;
      el.style.transform = `translate(-50%, -50%) rotate(${motion.rotation}deg) scale(${look.scale * motion.scale})`;
      el.style.opacity = String(motion.opacity * look.opacity);
      el.style.zIndex = String(clip.track + 1);
      // (a picture drawn with effects has its crop drawn in already)
      if (clip.kind === "image") el.style.clipPath = item.boxWidth > 0 ? "" : cropClipPath(motion.crop);

      if (clip.id === selectedClipId) {
        selectedBox = {
          x: motion.x * frameW,
          y: motion.y * frameH,
          width: widthPx * motion.scale,
          height: heightPx * motion.scale,
          rotation: motion.rotation,
          crop: clip.kind === "image" ? motion.crop : null,
          clip,
        };
      }
    }

    // A selected video gets a box around its picture (moves and scales, but never stretches).
    if (!selectedBox) {
      const video = activeVideos(clips, playhead).find((c) => c.id === selectedClipId);
      const asset = video && assets.find((a) => a.id === video.assetId);
      if (video && asset) {
        const shown = motionAt(video, playhead - video.start);
        selectedBox = { ...pictureRect(video, asset, frameW, frameH, playhead), rotation: shown.rotation, crop: shown.crop, clip: video };
      }
    }

    // The selection box follows the selected clip's real (not animated) place.
    if (selectedBox) {
      box.hidden = false;
      // The box hugs the part of the picture that shows (after cropping) and turns around the picture's own centre.
      const shown = visibleBox(selectedBox, selectedBox.crop ?? { left: 0, top: 0, right: 0, bottom: 0 });
      box.style.left = `${shown.left}px`;
      box.style.top = `${shown.top}px`;
      box.style.width = `${shown.width}px`;
      box.style.height = `${shown.height}px`;
      box.style.transformOrigin = `${shown.originX}px ${shown.originY}px`;
      box.style.transform = selectedBox.rotation ? `rotate(${selectedBox.rotation}deg)` : "";
      const kind = selectedBox.clip.kind;
      box.querySelectorAll<HTMLElement>("[data-handle]").forEach((h) => {
        const handle = h.dataset.handle as HandleId;
        // Text only stretches sideways; videos, and anything with keyframes, only scale from the corners.
        const cornersOnly = kind === "video" || selectedBox!.clip.keyframes.length > 0;
        h.hidden =
          handle === "rot"
            ? false
            : (kind === "text" && !TEXT_HANDLES.has(handle)) || (cornersOnly && !CORNER_HANDLES.has(handle));
      });
    } else {
      box.hidden = true;
    }
  };

  subscribe(["clips", "assets", "playhead", "selectedClipId", "trackCount"], update);
  new ResizeObserver(update).observe(frame);
  update();
}
