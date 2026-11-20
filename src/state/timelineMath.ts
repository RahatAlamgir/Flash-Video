import type { Clip } from "../types";

/** Shortest a clip is allowed to be, in seconds of source. */
export const MIN_CLIP_SOURCE = 0.1;
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

/** Tolerance for comparing times, so clips that touch are not treated as overlapping. */
const EPS = 1e-4;

/** How long a clip lasts on the timeline (speed changes it). */
export function clipDuration(clip: Clip): number {
  return (clip.outPoint - clip.inPoint) / clip.speed;
}

export function clipEnd(clip: Clip): number {
  return clip.start + clipDuration(clip);
}

/** Where the last clip ends. */
export function totalDuration(clips: Clip[]): number {
  return clips.reduce((latest, c) => Math.max(latest, clipEnd(c)), 0);
}

/** The most tracks a project can have. */
export const MAX_TRACKS = 8;

/** Is there room on `track` for something of `duration` seconds starting at `start`? */
export function isRangeFree(clips: Clip[], track: number, start: number, duration: number, excludeId?: string): boolean {
  return clipsOnTrack(clips, track, excludeId).every((o) => start + duration <= o.start + EPS || start >= clipEnd(o) - EPS);
}

/** Clips on one track, in time order. */
export function clipsOnTrack(clips: Clip[], track: number, excludeId?: string): Clip[] {
  return clips.filter((c) => c.track === track && c.id !== excludeId).sort((a, b) => a.start - b.start);
}

/** The clip playing on `track` at time `t`, if any. */
export function clipAtTime(clips: Clip[], track: number, t: number): Clip | undefined {
  return clips.find((c) => c.track === track && t >= c.start && t < clipEnd(c));
}

/** How far a clip may grow in each direction before it hits a neighbour. */
export function neighborLimits(clips: Clip[], clip: Clip): { minStart: number; maxEnd: number } {
  const others = clipsOnTrack(clips, clip.track, clip.id);
  const end = clipEnd(clip);
  const before = others.filter((o) => clipEnd(o) <= clip.start + EPS);
  const after = others.filter((o) => o.start >= end - EPS);
  return {
    minStart: before.reduce((m, o) => Math.max(m, clipEnd(o)), 0),
    maxEnd: after.reduce((m, o) => Math.min(m, o.start), Infinity),
  };
}

/**
 * Work out where a clip of `duration` can really go on `track` when the user
 * wants it at `desiredStart`. It sticks to nearby clip edges and `extraEdges`
 * (such as the playhead) within `snapDistance` seconds, and never overlaps another
 * clip on the same track.
 */
export function resolvePlacement(
  clips: Clip[],
  track: number,
  desiredStart: number,
  duration: number,
  excludeId?: string,
  snapDistance = 0,
  extraEdges: number[] = [],
): number {
  const others = clipsOnTrack(clips, track, excludeId);
  let start = Math.max(0, desiredStart);

  if (snapDistance > 0) {
    const edges = [0, ...extraEdges, ...others.flatMap((o) => [o.start, clipEnd(o)])];
    let bestDistance = snapDistance;
    let snapped = start;
    for (const edge of edges) {
      const startGap = Math.abs(start - edge);
      if (startGap < bestDistance) {
        bestDistance = startGap;
        snapped = edge;
      }
      const endGap = Math.abs(start + duration - edge);
      if (endGap < bestDistance) {
        bestDistance = endGap;
        snapped = edge - duration;
      }
    }
    start = Math.max(0, snapped);
  }

  const isFree = (s: number) => others.every((o) => s + duration <= o.start + EPS || s >= clipEnd(o) - EPS);
  if (isFree(start)) return start;

  // Blocked: use the closest free spot, flush against a neighbour.
  const candidates = [0, ...others.flatMap((o) => [clipEnd(o), o.start - duration])].filter(
    (s) => s >= 0 && isFree(s),
  );
  return candidates.reduce((best, s) => (Math.abs(s - start) < Math.abs(best - start) ? s : best), candidates[0] ?? start);
}
