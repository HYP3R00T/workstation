// Home's look, kept in this browser: the picture behind it. Its widgets are arranged in Core
// (features/apps/widgets/surfaces.ts).
import { createStore } from "@/lib/store.ts";
import type { SceneId } from "./Scene.tsx";

type HomeLook = {
  scene: SceneId;
  /** The one to come back to from none. */
  last: SceneId;
};

const SCENE_IDS: readonly SceneId[] = [
  "sand",
  "city",
  "mountains",
  "hills",
  "coast",
  "own",
  "none",
];

const KEY = "workstation.home.v2";

/** A stored look made whole. */
export function lookFrom(value: unknown): HomeLook {
  const raw = (value ?? {}) as Partial<Record<keyof HomeLook, unknown>>;
  const known = (id: unknown): SceneId =>
    SCENE_IDS.includes(id as SceneId) ? (id as SceneId) : "sand";
  const scene = known(raw.scene);
  const last = scene === "none" ? known(raw.last) : scene;
  return { scene, last: last === "none" ? "sand" : last };
}

function read(): HomeLook {
  try {
    return lookFrom(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return lookFrom(undefined);
  }
}

const look = createStore(read());

export function setScene(scene: SceneId): void {
  look.set(lookFrom({ last: look.get().last, scene }));
  localStorage.setItem(KEY, JSON.stringify(look.get()));
}

export const useHome = (): HomeLook => look.use();
