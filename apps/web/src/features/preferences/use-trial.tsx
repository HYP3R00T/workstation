// Ending a trial of a version, from its notice in the status bar and from Preferences, About: Keep, and Go back, which
// first says what happens to what was written since. Core does both (apps/core/src/machine/updates.ts).
import type { TrialWayBack, UpdateCheck } from "@workstation/protocol";
import { Button } from "@workstation/ui";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { call, request } from "@/lib/api.ts";

export function useTrial(
  update: UpdateCheck | undefined,
  /** Reads it again. */
  reload: () => void,
): {
  /** Keep and Go back. */
  buttons: ReactNode;
  /** The question of Go back. Apart from the buttons: a pop-up they are in closes. */
  dialog: ReactNode;
  /** What did not work. */
  problem: string | undefined;
} {
  const [asking, setAsking] = useState<ConfirmSpec>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { trial, last, running } = update ?? {};
  const act = async (work: () => Promise<string | undefined>) => {
    setBusy(true);
    setFailed(await work());
    setBusy(false);
    reload();
  };
  const ask = () =>
    act(async () => {
      const answer = await request<TrialWayBack>("GET", "/api/trial/back");
      if (!answer.ok) return answer.problem;
      const { to, text } = answer.value;
      setAsking({
        title: `Go back to ${to}?`,
        description: `${text} Workstation restarts.`,
        confirm: "Go back",
        run: async () => {
          const problem = await call("POST", "/api/trial/back");
          reload();
          return problem;
        },
      });
      return undefined;
    });
  const off = busy || running === true;
  return {
    buttons: (
      <span className="inline-flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          disabled={off}
          onClick={() => void ask()}
        >
          <Undo2Icon />
          Go back
        </Button>
        <Button
          size="sm"
          disabled={off}
          onClick={() => void act(() => call("POST", "/api/trial/keep"))}
        >
          <CheckIcon />
          Keep
        </Button>
      </span>
    ),
    dialog: (
      <ConfirmDialog spec={asking} onClose={() => setAsking(undefined)} />
    ),
    problem:
      failed ??
      // Going back that did not work, since the trial began.
      (trial !== undefined && last?.ok === false && last.at > trial.startedAt
        ? last.detail
        : undefined),
  };
}
