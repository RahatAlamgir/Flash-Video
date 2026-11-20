/** Common canvas shapes: for widescreen video, phones, social media. */
export interface CanvasPreset {
  label: string;
  width: number;
  height: number;
}

export const CANVAS_PRESETS: CanvasPreset[] = [
  { label: "Landscape", width: 1920, height: 1080 },
  { label: "Vertical", width: 1080, height: 1920 },
  { label: "Square", width: 1080, height: 1080 },
  { label: "Portrait", width: 1080, height: 1350 },
  { label: "Classic", width: 1440, height: 1080 },
  { label: "Cinema", width: 2560, height: 1080 },
];

/** Sizes the canvas clicks onto when dragged close to them. */
export const NICE_SIZES = [360, 480, 540, 720, 1080, 1280, 1350, 1440, 1920, 2160, 2560, 3840];
