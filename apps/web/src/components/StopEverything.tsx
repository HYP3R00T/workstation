// "Stop everything", from Activity or the palette: asks once, then every agent, worker, command and question ends.
import type { StoppedAll } from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";
import { ConfirmDialog, type ConfirmSpec } from "./dialogs.tsx";

const spec = createStore<ConfirmSpec | undefined>(undefined);

export const askToStopEverything = (): void =>
  spec.set({
    title: "Stop everything?",
    description:
      "Every answer, worker, studio job, background command and open question ends. Schedules stay.",
    confirm: "Stop everything",
    run: async () => {
      const done = await request<StoppedAll>("POST", "/api/stop-everything");
      if (!done.ok) return done.problem;
      return done.value.left === 0
        ? undefined
        : `${done.value.left} still stopping. Try again in a moment.`;
    },
  });

export function StopEverythingDialog() {
  return (
    <ConfirmDialog spec={spec.use()} onClose={() => spec.set(undefined)} />
  );
}
