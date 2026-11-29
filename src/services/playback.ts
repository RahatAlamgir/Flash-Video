import { animationAt } from "../overlay/animation";
import { keyPixels } from "../overlay/chromaKey";
import { activeCutout } from "../overlay/cutout";
import { cropClipPath, effectsFilter, enhanceFilter, videoCropClipPath } from "../overlay/geometry";
import { motionAt } from "../overlay/motion";
import { getState, setState, subscribe } from "../state/store";
import { fadeGain } from "../state/audio";
import { clipAtTime, clipDuration, totalDuration } from "../state/timelineMath";
import type { ChromaKey, Clip, MediaAsset } from "../types";
import { clamp } from "../utils/dom";

/**
 * Plays the timeline. The playhead runs on its own clock (so gaps between clips
 * play as black), and each track has its own <video> player stacked in the
 * preview, with higher tracks on top. Detached sounds play through hidden <audio>
 * players. Audio from every track mixes together.
 */

/** If a player drifts this far from where it should be while playing, jump it back. */
const DRIFT_LIMIT = 0.3;
/** While paused, only re-seek when the frame is off by more than this. */
const SEEK_TOLERANCE = 0.04;
const HAVE_NOTHING = 0;
/** Longest step the clock may take in one frame (protects against long stalls). */
const MAX_FRAME_STEP = 0.25;

let stage: HTMLElement;
/** One picture player per track, and one sound player per track (for detached sounds). */
const players = new Map<number, HTMLVideoElement>();
const soundPlayers = new Map<number, HTMLAudioElement>();
/** Source time to jump to once a newly loaded file is ready. */
const pendingSeek = new WeakMap<HTMLMediaElement, number>();
let rafId = 0;
let lastFrameTime = 0;

export function initPlayback(stageElement: HTMLElement): void {
  stage = stageElement;
  subscribe(["clips", "trackCount", "assets"], onTimelineChanged);
}

export function togglePlay(): void {
  if (getState().playing) pause();
  else play();
}

export function play(): void {
  const { clips, playhead } = getState();
  if (clips.length === 0) return;
  if (playhead >= totalDuration(clips) - 0.03) setState({ playhead: 0 });

  setState({ playing: true });
  syncPlayers(getState().playhead, true);
  lastFrameTime = performance.now();
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(tick);
}

export function pause(): void {
  setState({ playing: false });
  cancelAnimationFrame(rafId);
  players.forEach((p) => p.pause());
  soundPlayers.forEach((p) => p.pause());
}

/** Move the playhead to timeline time `t` (seconds). */
export function seek(t: number): void {
  const target = clamp(t, 0, totalDuration(getState().clips));
  setState({ playhead: target });
  syncPlayers(target, getState().playing);
}

function tick(now: number): void {
  if (!getState().playing) return;
  const step = Math.min((now - lastFrameTime) / 1000, MAX_FRAME_STEP);
  lastFrameTime = now;

  const total = totalDuration(getState().clips);
  const t = getState().playhead + step;
  if (t >= total) {
    setState({ playhead: total });
    syncPlayers(total, false);
    pause();
    return;
  }
  setState({ playhead: t });
  syncPlayers(t, true);
  rafId = requestAnimationFrame(tick);
}

/** Make every track's players show (and, if playing, play) timeline time `t`. */
function syncPlayers(t: number, playing: boolean): void {
  const { trackCount } = getState();
  for (let track = 0; track < trackCount; track++) syncTrack(track, t, playing);
}

function syncTrack(track: number, t: number, playing: boolean): void {
  const { clips, assets } = getState();
  // Text and pictures are drawn by the overlay layer; only video and detached sound play here.
  const found = clipAtTime(clips, track, t);
  const asset = found && assets.find((a) => a.id === found.assetId);
  // (a file the player can't play has no url until its preview copy is ready: nothing to show or play yet)
  const video = found?.kind === "video" && asset?.url ? found : undefined;
  const sound = found?.kind === "audio" && asset?.url ? found : undefined;

  // The picture.
  const picture = video ? getPlayer(track) : players.get(track);
  if (picture) {
    if (video && asset) {
      picture.classList.remove("is-idle");
      picture.muted = video.audioDetached; // its sound plays from its own clip
      applyPictureTransform(picture, video, asset, t);
      driveMedia(picture, video, asset, t, playing);
    } else {
      picture.pause();
      picture.classList.add("is-idle");
      const keyed = keyCanvases.get(picture);
      if (keyed) keyed.style.display = "none";
    }
  }

  // A detached sound.
  const speaker = sound ? getSoundPlayer(track) : soundPlayers.get(track);
  if (speaker) {
    if (sound && asset) driveMedia(speaker, sound, asset, t, playing);
    else speaker.pause();
  }
}

/** Size and place the video picture in the frame, the way the user set it. */
function applyPictureTransform(player: HTMLVideoElement, clip: Clip, asset: MediaAsset, t: number): void {
  const move = clip.transform;
  if (!move) return;
  const local = t - clip.start;
  // With keyframes, the picture glides from one to the next as time passes; its transitions fade, slide or zoom it.
  const motion = motionAt(clip, local);
  const look = animationAt(move.animation, local, clipDuration(clip));

  // See-through videos show whatever is on the tracks below (the frame's background is black).
  const opacity = motion.opacity * look.opacity;
  // With background removal the picture is shown on a canvas (the video itself keeps playing, hidden); the look goes on whichever is shown.
  // (the AI cut-out replaces colour removal: the see-through copy is already cut out)
  const keyed = move.chroma.enabled && !activeCutout(clip) && !keyBroken.has(player);
  const keyCanvas = keyed ? ensureKeyCanvas(player) : keyCanvases.get(player);
  const shown: HTMLElement = keyed && keyCanvas ? keyCanvas : player;
  if (keyCanvas) {
    keyCanvas.style.display = keyed ? "block" : "none";
    player.style.visibility = keyed ? "hidden" : "";
    if (shown === keyCanvas) clearLook(player);
    else clearLook(keyCanvas);
  }
  shown.style.opacity = opacity < 0.999 ? String(opacity) : "";

  // The player fills the frame and the picture is centred in it, so moving, turning and scaling the player does
  // the same to the picture. Percentages are of the player's own size (= the frame), so this stays right when
  // the preview is resized or the canvas changes.
  const dx = (motion.x - 0.5 + look.dx) * 100;
  const dy = (motion.y - 0.5 + look.dy) * 100;
  const scale = move.scale * motion.scale * look.scale;
  const parts: string[] = [];
  if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) parts.push(`translate(${dx}%, ${dy}%)`);
  if (motion.rotation) parts.push(`rotate(${motion.rotation}deg)`);
  if (scale !== 1) parts.push(`scale(${scale})`);
  shown.style.transform = parts.join(" ");

  // Crop (cut off the edges of the picture), colour clean-up, and shadow / glow around it.
  const frameW = player.clientWidth;
  const frameH = player.clientHeight;
  shown.style.clipPath = asset.width > 0 && asset.height > 0 ? videoCropClipPath(motion.crop, frameW, frameH, asset.width / asset.height) : cropClipPath(motion.crop);
  shown.style.filter = enhanceFilter({ ...move.enhance, brightness: motion.brightness, contrast: motion.contrast, saturation: motion.saturation, sharpen: motion.sharpen });
  if (keyed) {
    keySettings.set(player, move.chroma);
    drawKeyed(player);
  }
  const wrapper = player.parentElement;
  if (wrapper) wrapper.style.filter = effectsFilter({ ...move.effects, shadowOpacity: motion.shadowOpacity, glowOpacity: motion.glowOpacity }, frameH);
}

/** The canvases that show a video with its background removed (one per player). */
const keyCanvases = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();
const keySettings = new WeakMap<HTMLVideoElement, ChromaKey>();
/** Players whose picture could not be read (then the video is just shown as it is). */
const keyBroken = new WeakSet<HTMLVideoElement>();
/** The picture is drawn at most this wide (keeps the pixel work fast). */
const KEY_MAX_WIDTH = 960;

function ensureKeyCanvas(player: HTMLVideoElement): HTMLCanvasElement {
  let canvas = keyCanvases.get(player);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "preview-video preview-key";
    player.after(canvas);
    keyCanvases.set(player, canvas);
    // A new picture arrives after a jump in time: draw it as soon as it is there.
    const redraw = () => drawKeyed(player);
    for (const name of ["seeked", "loadeddata", "canplay"]) player.addEventListener(name, redraw);
  }
  return canvas;
}

/** Take the look off an element that is not the one shown. */
function clearLook(element: HTMLElement): void {
  element.style.opacity = "";
  element.style.transform = "";
  element.style.clipPath = "";
  element.style.filter = "";
}

/** Draw the video's current picture on its canvas, with the chosen colour made see-through. */
function drawKeyed(player: HTMLVideoElement): void {
  const canvas = keyCanvases.get(player);
  const chroma = keySettings.get(player);
  if (!canvas || !chroma || !chroma.enabled || player.readyState < 2 || !player.videoWidth) return;
  const boxW = player.clientWidth;
  const boxH = player.clientHeight;
  if (!boxW || !boxH) return;

  const shrink = Math.min(1, KEY_MAX_WIDTH / boxW);
  const w = Math.max(1, Math.round(boxW * shrink));
  const h = Math.max(1, Math.round(boxH * shrink));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, w, h);
  // Where the picture sits in the player (the same as the video's "contain").
  const fit = Math.min(w / player.videoWidth, h / player.videoHeight);
  const dw = Math.max(1, Math.round(player.videoWidth * fit));
  const dh = Math.max(1, Math.round(player.videoHeight * fit));
  const dx = Math.round((w - dw) / 2);
  const dy = Math.round((h - dh) / 2);
  try {
    ctx.drawImage(player, dx, dy, dw, dh);
    const pixels = ctx.getImageData(dx, dy, dw, dh);
    keyPixels(pixels.data, chroma);
    ctx.putImageData(pixels, dx, dy);
  } catch (error) {
    // The browser won't let the picture be read: show the video as it is rather than break playback.
    console.warn("Background removal could not read the video:", error);
    keyBroken.add(player);
    canvas.style.display = "none";
    player.style.visibility = "";
  }
}

/** Point a player at the right file and moment, with the clip's speed and volume. */
function driveMedia(player: HTMLMediaElement, clip: Clip, asset: MediaAsset, t: number, playing: boolean): void {
  // With an AI cut-out the player shows the see-through copy, which starts at the cut-out's `from` in the source.
  const cut = clip.kind === "video" ? activeCutout(clip) : null;
  const sourceTime = clip.inPoint + (t - clip.start) * clip.speed - (cut?.from ?? 0);
  const sourceKey = cut ? `${asset.id}|${cut.id}` : asset.id;
  player.volume = clamp(motionAt(clip, t - clip.start).volume * fadeGain(clip.audio, t - clip.start, clipDuration(clip)), 0, 1);
  player.playbackRate = clip.speed;

  if (player.dataset.assetId !== sourceKey) {
    player.dataset.assetId = sourceKey;
    pendingSeek.set(player, sourceTime);
    player.src = cut ? cut.url : asset.url;
  } else if (player.readyState === HAVE_NOTHING) {
    pendingSeek.set(player, sourceTime);
  } else {
    const drift = Math.abs(player.currentTime - sourceTime);
    if (drift > (playing ? DRIFT_LIMIT : SEEK_TOLERANCE)) player.currentTime = sourceTime;
  }

  if (playing && player.paused) void player.play().catch(() => undefined);
  else if (!playing && !player.paused) player.pause();
}

/** When a newly loaded file is ready: jump to the right moment and start if the timeline is playing. */
function onLoaded(player: HTMLMediaElement, isIdle: () => boolean): void {
  const wanted = pendingSeek.get(player);
  if (wanted !== undefined) {
    player.currentTime = wanted;
    pendingSeek.delete(player);
  }
  if (getState().playing && !isIdle()) void player.play().catch(() => undefined);
}

function getPlayer(track: number): HTMLVideoElement {
  const existing = players.get(track);
  if (existing) return existing;

  const player = document.createElement("video");
  player.className = "preview-video is-idle";
  player.preload = "auto";
  player.playsInline = true;
  player.crossOrigin = "anonymous"; // lets the picture be read for background removal (the app's file protocol allows it)
  player.addEventListener("loadedmetadata", () => onLoaded(player, () => player.classList.contains("is-idle")));
  // The player sits in a box of its own: the box carries the shadow / glow, so a cropped picture still has them.
  const box = document.createElement("div");
  box.className = "preview-player";
  box.style.zIndex = String(track + 1);
  box.appendChild(player);
  stage.prepend(box);
  players.set(track, player);
  return player;
}

function getSoundPlayer(track: number): HTMLAudioElement {
  const existing = soundPlayers.get(track);
  if (existing) return existing;

  const player = document.createElement("audio");
  player.preload = "auto";
  player.addEventListener("loadedmetadata", () => onLoaded(player, () => false));
  soundPlayers.set(track, player);
  return player;
}

/** Keep the preview in step when clips or tracks change. */
function onTimelineChanged(): void {
  const { clips, playhead, trackCount, playing } = getState();

  for (const [track, player] of players) {
    if (track >= trackCount) {
      player.pause();
      player.parentElement?.remove();
      players.delete(track);
    }
  }
  for (const [track, player] of soundPlayers) {
    if (track >= trackCount) {
      player.pause();
      soundPlayers.delete(track);
    }
  }

  if (clips.length === 0) {
    pause();
    setState({ playhead: 0 });
    players.forEach((p) => p.classList.add("is-idle"));
    return;
  }
  const clamped = Math.min(playhead, totalDuration(clips));
  if (clamped !== playhead) setState({ playhead: clamped });
  syncPlayers(clamped, playing);
}
