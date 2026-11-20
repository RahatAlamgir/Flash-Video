import type { ProjectState } from "../types";

type StateKey = keyof ProjectState;
type Listener = () => void;

interface Subscription {
  keys: StateKey[];
  fn: Listener;
}

let state: ProjectState = {
  assets: [],
  clips: [],
  canvas: null,
  trackCount: 2,
  selectedClipId: null,
  selectedAssetId: null,
  playhead: 0,
  playing: false,
  zoom: 60,
};

const subscriptions: Subscription[] = [];

export function getState(): ProjectState {
  return state;
}

/** Merge a partial update. Only listeners watching a changed key are called. */
export function setState(patch: Partial<ProjectState>): void {
  const changed = (Object.keys(patch) as StateKey[]).filter((k) => patch[k] !== state[k]);
  if (changed.length === 0) return;
  state = { ...state, ...patch };
  for (const sub of [...subscriptions]) {
    if (sub.keys.some((k) => changed.includes(k))) sub.fn();
  }
}

/** Run `fn` whenever one of `keys` changes. Returns an unsubscribe function. */
export function subscribe(keys: StateKey[], fn: Listener): () => void {
  const sub: Subscription = { keys, fn };
  subscriptions.push(sub);
  return () => {
    const i = subscriptions.indexOf(sub);
    if (i >= 0) subscriptions.splice(i, 1);
  };
}
