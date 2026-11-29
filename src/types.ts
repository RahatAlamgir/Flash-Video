export type AssetKind = "video" | "image" | "audio";

/** A video or picture the user imported into the media library. */
export interface MediaAsset {
  id: string;
  /** Pictures have no real length; they get a very long one so they can be stretched on the timeline. */
  kind: AssetKind;
  /** Does the file have a sound track? (Always false for pictures; always true for sound files.) */
  hasAudio: boolean;
  name: string;
  /** Absolute path on disk. */
  path: string;
  /**
   * URL the player can load (asset:// protocol). For videos the player can't play directly this points to the
   * smaller copy made for the preview (empty while it is still being made). The export always uses `path`.
   */
  url: string;
  /** Frames per second of a video (0 when unknown). */
  fps: number;
  /** Videos in formats the player can't play get a preview copy made in the background. */
  preview: "ready" | "making" | "failed";
  /** While the preview copy is being made: how far along it is, 0 to 1. */
  previewProgress: number;
  /** Length in seconds. */
  duration: number;
  width: number;
  height: number;
  /** File size in bytes. */
  size: number;
}

/** Sound clean-up settings for one clip. Most of these are applied when exporting. */
export interface AudioSettings {
  /** Background noise removal: 0 off, 1 light, 2 medium, 3 strong. */
  denoise: 0 | 1 | 2 | 3;
  /** Cut low rumble (below about 80 Hz). */
  lowCut: boolean;
  /** Even out loudness so quiet and loud parts are closer. */
  normalize: boolean;
  /** Seconds to fade the sound in at the start of the clip. */
  fadeIn: number;
  /** Seconds to fade the sound out at the end of the clip. */
  fadeOut: number;
}

/**
 * What a clip is: a video file, a piece of text, a picture, a drawn shape, or a detached sound
 * (the sound of a video, with no picture).
 */
export type ClipKind = "video" | "text" | "image" | "audio" | "shape";

/** Where a video's picture sits in the frame, how big it is, and how it looks. */
export interface VideoTransform {
  /** Centre of the picture as a fraction of the frame (0.5 = middle). */
  x: number;
  y: number;
  /** 1 = the picture fits the frame; 0.5 = half that size; 2 = twice. */
  scale: number;
  /** 1 = solid, 0 = invisible. */
  opacity: number;
  /** Degrees clockwise. */
  rotation: number;
  crop: Crop;
  /** How it comes in and goes out (these are its transitions). */
  animation: AnimationSettings;
  effects: EffectsStyle;
  enhance: EnhanceSettings;
  /** Background removal (one colour). */
  chroma: ChromaKey;
  /** AI background removal, once it has been made (null = none). */
  cutout: Cutout | null;
}

/** What the AI cut-out is for: people in video, or products and objects. */
export type CutoutTarget = "person" | "product";

/**
 * An AI cut-out of a video or a picture: the background has been removed by a model (see src-tauri/src/commands/cutout).
 * For a video, `path` is the mask video and `url` the see-through copy the preview plays; both start at source time
 * `from` and cover the source up to `to`. For a picture, `path` and `url` are the new PNG with a transparent background.
 */
export interface Cutout {
  id: string;
  target: CutoutTarget;
  from: number;
  to: number;
  path: string;
  url: string;
}

/** Remove one colour from a picture (a green screen): pixels close to it become see-through. */
export interface ChromaKey {
  enabled: boolean;
  /** The colour to remove, as #rrggbb. */
  color: string;
  /** How far from the colour still counts as it, 0 to 1. */
  similarity: number;
  /** Soft edge: how gradually the picture turns see-through, 0 to 1. */
  softness: number;
}

/** Edges cut away from a picture, each as a fraction of it (0 to 0.9). */
export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Picture clean-up for videos. Colour changes show in the preview; noise removal and sharpening only in the export. */
export interface EnhanceSettings {
  /** Picture noise removal: 0 off, 1 light, 2 medium, 3 strong. */
  denoise: 0 | 1 | 2 | 3;
  /** 0 to 1 */
  sharpen: number;
  /** -1 to 1 (0 = unchanged) */
  brightness: number;
  /** 0 to 2 (1 = unchanged) */
  contrast: number;
  /** 0 to 3 (1 = unchanged) */
  saturation: number;
  /** Slow motion: make in-between frames so it is smooth instead of stuttering (slower to export). */
  smoothSlow: boolean;
}

export type AnimationKind = "none" | "fade" | "slide-left" | "slide-right" | "slide-up" | "slide-down" | "zoom" | "pop";

/** How an overlay appears ("in") and disappears ("out"). */
export interface AnimationSettings {
  inKind: AnimationKind;
  /** Seconds the entrance takes. */
  inDuration: number;
  outKind: AnimationKind;
  /** Seconds the exit takes. */
  outDuration: number;
}

export interface TextStyle {
  text: string;
  fontFamily: string;
  /** Font size as a fraction of the frame height (0.08 = 8%). */
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: "left" | "center" | "right";
  /** Dark outline around the letters, to read on any background. */
  outline: boolean;
  /** Coloured box behind the text. */
  background: boolean;
  backgroundColor: string;
}

export type ShapeKind =
  | "rectangle"
  | "rounded"
  | "ellipse"
  | "triangle"
  | "star"
  | "diamond"
  | "hexagon"
  | "heart"
  | "plus"
  | "arrow-right"
  | "arrow-left"
  | "arrow-up"
  | "arrow-down";

/** Shadow and glow around a text or shape. Sizes are fractions of the frame height (0.01 = 1%). */
export interface EffectsStyle {
  shadow: boolean;
  shadowColor: string;
  /** 0 to 1 */
  shadowOpacity: number;
  shadowBlur: number;
  /** How far the shadow is moved away from the object. */
  shadowDistance: number;
  /** Which way it falls, in degrees (0 = right, 90 = down). */
  shadowAngle: number;
  glow: boolean;
  glowColor: string;
  /** 0 to 1: how strong the glow is. */
  glowOpacity: number;
  /** How far the glow reaches. */
  glowSize: number;
}

/** How a drawn shape looks. Its size is the overlay's width and aspect. */
export interface ShapeStyle {
  kind: ShapeKind;
  fillColor: string;
  /** How solid the fill is, 0 to 1 (the border has its own opacity, and the whole shape has Appearance > Opacity). */
  fillOpacity: number;
  /** The outline is off until the user turns it on. */
  border: boolean;
  borderColor: string;
  /** Outline thickness as a fraction of the frame height (0.01 = 1%). */
  borderWidth: number;
  /** The outline's own opacity, 0 to 1 (separate from the shape's overall opacity). */
  borderOpacity: number;
}

/** Position, size, look and animation of a text, picture or shape laid over the video. */
export interface OverlayProps {
  /** Centre of the overlay as a fraction of the frame (0 = left/top edge, 1 = right/bottom edge). */
  x: number;
  y: number;
  /** Width as a fraction of the frame width. For text this is the width the text wraps at. */
  width: number;
  /**
   * The picture's own shape: its width divided by its height, in pixels. Pictures only (0 for text).
   * Because the shape is kept here, a picture keeps its proportions when the canvas changes shape.
   */
  aspect: number;
  /** 0 to 1 */
  opacity: number;
  /** Degrees clockwise. */
  rotation: number;
  /** Pictures only. */
  crop: Crop;
  animation: AnimationSettings;
  /** Only for text clips. */
  text: TextStyle | null;
  /** Only for shape clips. */
  shape: ShapeStyle | null;
  /** Shadow and glow (used by text and shapes). */
  effects: EffectsStyle;
  /** Pictures only: background removal (one colour). */
  chroma: ChromaKey;
  /** Pictures only: AI background removal, once it has been made (null = none). */
  cutout: Cutout | null;
}

/**
 * One moment of a clip: where it is, how big, turned, see-through, how loud and how it is cropped, all together.
 * Between two keyframes everything glides from one to the next. Before the first and after the last it stays put.
 */
export interface Keyframe {
  /** Seconds after the clip's start (timeline seconds, so speed does not change it). */
  time: number;
  /** Centre of the object as a fraction of the frame. */
  x: number;
  y: number;
  /** Size multiplier on top of the object's own size (1 = its normal size). */
  scale: number;
  /** Degrees clockwise. */
  rotation: number;
  /** 0 to 1 */
  opacity: number;
  /** 0 to 1 (videos and sounds). */
  volume: number;
  crop: Crop;
  /** Strength of the shadow and of the glow (videos), so they can fade in or out. */
  shadowOpacity: number;
  glowOpacity: number;
  /** Clean-up of a video's picture: sharpness 0..1, brightness -1..1, contrast 0..2, colour 0..3. */
  sharpen: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

/** A piece of an asset placed on the timeline. */
export interface Clip {
  id: string;
  kind: ClipKind;
  /** The video or picture file. Text and shape clips have none (empty). */
  assetId: string;
  /** Position, size and animation for text and picture clips; null for video. */
  overlay: OverlayProps | null;
  /** Where the picture sits and how big it is. Video clips only; null for everything else. */
  transform: VideoTransform | null;
  /** True when this video's sound was detached into its own audio clip, so the video itself is silent. */
  audioDetached: boolean;
  /** Which track the clip sits on. 0 is the bottom track; higher tracks play on top. */
  track: number;
  /** Where the clip begins on the timeline, in seconds. */
  start: number;
  /** Start of the used part, in seconds of the source file. */
  inPoint: number;
  /** End of the used part, in seconds of the source file. */
  outPoint: number;
  /** Playback speed, 1 = normal. */
  speed: number;
  /** Volume from 0 to 1. */
  volume: number;
  audio: AudioSettings;
  /** The clip at different moments (position, size, turn, opacity, volume, crop). Empty = it just has its fixed settings. */
  keyframes: Keyframe[];
}

/** The size of the video picture, in pixels. */
export interface CanvasSetting {
  width: number;
  height: number;
}

export interface ProjectState {
  assets: MediaAsset[];
  clips: Clip[];
  /** The canvas the user chose, or null to follow the first video clip automatically. */
  canvas: CanvasSetting | null;
  /** How many tracks the timeline has. */
  trackCount: number;
  selectedClipId: string | null;
  selectedAssetId: string | null;
  /** Current timeline position in seconds. */
  playhead: number;
  playing: boolean;
  /** Timeline zoom in pixels per second. */
  zoom: number;
}
