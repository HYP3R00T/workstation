// The side of the window last used: of two conversations side by side, the one whose message box, model and commands the
// keys and the palette mean.
import { createStore } from "@/lib/store.ts";

export type Side = "left" | "right";
export const usedSide = createStore<Side>("left");
