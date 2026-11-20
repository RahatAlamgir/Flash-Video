export type AssetKind = "video" | "image";

/** A video or picture the user imported into the media library. */
export interface MediaAsset {
  id: string;
  /** Pictures have no real length; they get a very long one so they can be stretched on the timeline. */
  kind: AssetKind;
  /** Does the file have a sound track? (Always false for pictures.) */
  hasAudio: boolean;
  name: string;
  /** Absolute path on disk. */
  path: string;
  /** URL the player can load (asset:// protocol). */
  url: string;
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

/** Where a video's picture sits in the frame and how big it is. */
export interface VideoTransform {
  /** Centre of the picture as a fraction of the frame (0.5 = middle). */
  x: number;
  y: number;
  /** 1 = the picture fits the frame; 0.5 = half that size; 2 = twice. */
  scale: number;
  /** 1 = solid, 0 = invisible. */
  opacity: number;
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

export type ShapeKind = "rectangle" | "rounded" | "ellipse" | "triangle" | "star";

/** How a drawn shape looks. Its size is the overlay's width and aspect. */
export interface ShapeStyle {
  kind: ShapeKind;
  fillColor: string;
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
  animation: AnimationSettings;
  /** Only for text clips. */
  text: TextStyle | null;
  /** Only for shape clips. */
  shape: ShapeStyle | null;
}

/**
 * A stop on an object's path. Between two keyframes the object glides from one to the next.
 * Before the first and after the last it stays put.
 */
export interface Keyframe {
  /** Seconds after the clip's start (timeline seconds, so speed does not change it). */
  time: number;
  /** Centre of the object as a fraction of the frame. */
  x: number;
  y: number;
  /** Size multiplier on top of the object's own size (1 = its normal size). */
  scale: number;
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
  /** Where the object is at different moments (video, text, picture and shape clips). Empty = stays where it is. */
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
