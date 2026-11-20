import { motionAt } from "../overlay/motion";
import { getState, setState, subscribe } from "../state/store";
import { fadeGain } from "../state/audio";
import { clipAtTime, clipDuration, totalDuration } from "../state/timelineMath";
import type { Clip, MediaAsset } from "../types";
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
  const video = found?.kind === "video" && asset ? found : undefined;
  const sound = found?.kind === "audio" && asset ? found : undefined;

  // The picture.
  const picture = video ? getPlayer(track) : players.get(track);
  if (picture) {
    if (video && asset) {
      picture.classList.remove("is-idle");
      picture.muted = video.audioDetached; // its sound plays from its own clip
      applyPictureTransform(picture, video, t);
      driveMedia(picture, video, asset, t, playing);
    } else {
      picture.pause();
      picture.classList.add("is-idle");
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
function applyPictureTransform(player: HTMLVideoElement, clip: Clip, t: number): void {
  const move = clip.transform;
  // With keyframes, the picture glides from one to the next as time passes.
  const motion = motionAt(clip, t - clip.start);
  // See-through videos show whatever is on the tracks below (the frame's background is black).
  player.style.opacity = move && move.opacity < 1 ? String(move.opacity) : "";
  if (!move || (motion.x === 0.5 && motion.y === 0.5 && move.scale * motion.scale === 1)) {
    player.style.transform = "";
    return;
  }
  // The player fills the frame and the picture is centred in it, so scaling the player scales the
  // picture around the middle. Percentages are of the player's own size (= the frame), so this
  // stays right when the preview is resized or the canvas changes.
  const dx = (motion.x - 0.5) * 100;
  const dy = (motion.y - 0.5) * 100;
  player.style.transform = `translate(${dx}%, ${dy}%) scale(${move.scale * motion.scale})`;
}

/** Point a player at the right file and moment, with the clip's speed and volume. */
function driveMedia(player: HTMLMediaElement, clip: Clip, asset: MediaAsset, t: number, playing: boolean): void {
  const sourceTime = clip.inPoint + (t - clip.start) * clip.speed;
  player.volume = clip.volume * fadeGain(clip.audio, t - clip.start, clipDuration(clip));
  player.playbackRate = clip.speed;

  if (player.dataset.assetId !== asset.id) {
    player.dataset.assetId = asset.id;
    pendingSeek.set(player, sourceTime);
    player.src = asset.url;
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
  player.style.zIndex = String(track + 1);
  player.addEventListener("loadedmetadata", () => onLoaded(player, () => player.classList.contains("is-idle")));
  stage.prepend(player);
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
      player.remove();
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
