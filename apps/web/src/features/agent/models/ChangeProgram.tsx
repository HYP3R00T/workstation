// A model of the other program, Claude Code or pi, for a conversation that uses something only its own program has: what
// it would be without is said first. Everything else of it goes along, so then nothing is asked.
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { call, read } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";
import { onClaude, PROGRAM_NAMES } from "@/state/settings/programs.ts";

type Model = { provider: string; modelId: string };

const spec = createStore<ConfirmSpec | undefined>(undefined);

/** Changes the model of a conversation that has `from` now. */
export async function changeModel(
  conversation: number,
  from: Model,
  to: Model,
): Promise<void> {
  const path = `/api/conversations/${conversation}`;
  const change = () => call("PUT", `${path}/model`, to);
  const other = onClaude(from) !== onClaude(to);
  const names = other
    ? ((await read<{ names: string[] }>(`${path}/only-here`))?.names ?? [])
    : [];
  if (names.length === 0) {
    await change();
    return;
  }
  const here = PROGRAM_NAMES[onClaude(from) ? "claude-code" : "pi"];
  spec.set({
    title: `Go on without ${names.join(", ")}?`,
    description: `This conversation uses ${names.length === 1 ? "it" : "them"}, and only ${here} has ${names.length === 1 ? "it" : "them"}. Everything else goes along, and you can change back.`,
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
