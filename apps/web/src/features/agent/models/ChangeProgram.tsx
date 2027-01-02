// A model of the other program, Claude Code or pi, for a conversation that uses something only its own program has: what
// it would be without is said first. Everything else of it goes along, so then nothing is asked.
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { call, read } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

type Model = { provider: string; modelId: string };

const spec = createStore<ConfirmSpec | undefined>(undefined);

/** Changes the model of a conversation. */
export async function changeModel(
  conversation: number,
  to: Model,
): Promise<void> {
  const path = `/api/conversations/${conversation}`;
  const change = () => call("PUT", `${path}/model`, to);
  const { names, program } = (await read<{ names: string[]; program: string }>(
    `${path}/only-here?provider=${encodeURIComponent(to.provider)}`,
  )) ?? { names: [], program: "" };
  if (names.length === 0) {
    await change();
    return;
  }
  spec.set({
    title: `Go on without ${names.join(", ")}?`,
    description: `This conversation uses ${names.length === 1 ? "it" : "them"}, and only ${program} has ${names.length === 1 ? "it" : "them"}. Everything else goes along, and you can change back.`,
    confirm: "Change model",
    harmless: true,
    run: change,
  });
}

export function ChangeProgramDialog() {
  return (
    <ConfirmDialog spec={spec.use()} onClose={() => spec.set(undefined)} />
  );
}
