/**
 * Pictures loaded into memory, so shadows and glow can be drawn around them (that needs the picture's pixels on a canvas).
 * `peekImage` answers right away (null if it isn't loaded yet); `loadImage` loads it.
 */

const loaded = new Map<string, HTMLImageElement>();
const loading = new Map<string, Promise<HTMLImageElement>>();

export function peekImage(url: string): HTMLImageElement | null {
  return loaded.get(url) ?? null;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  const ready = loaded.get(url);
  if (ready) return Promise.resolve(ready);
  let pending = loading.get(url);
  if (!pending) {
    pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous"; // lets the pixels be read (background removal); the app's file protocol allows it
      image.onload = () => {
        loaded.set(url, image);
        loading.delete(url);
        resolve(image);
      };
      image.onerror = () => {
        loading.delete(url);
        reject(new Error("The picture could not be loaded."));
      };
      image.src = url;
    });
    loading.set(url, pending);
  }
  return pending;
}
