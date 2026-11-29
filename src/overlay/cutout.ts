import type { Clip, Cutout } from "../types";

/**
 * The AI cut-out a clip is using right now, or null. A video's cut-out only covers the part of the file it was made
 * for: if the clip has since been stretched past that (trimmed longer), the cut-out is not used until it is made again.
 */
export function activeCutout(clip: Clip): Cutout | null {
  const cut = (clip.kind === "video" ? clip.transform?.cutout : clip.overlay?.cutout) ?? null;
  if (!cut) return null;
  if (clip.kind !== "video") return cut; // a picture's cut-out is the whole picture
  const slack = 0.05;
  return clip.inPoint >= cut.from - slack && clip.outPoint <= cut.to + slack ? cut : null;
}

/** Has the clip a cut-out that no longer covers it (it was lengthened after the cut-out was made)? */
export function cutoutOutdated(clip: Clip): boolean {
  const cut = (clip.kind === "video" ? clip.transform?.cutout : clip.overlay?.cutout) ?? null;
  return !!cut && !activeCutout(clip);
}
