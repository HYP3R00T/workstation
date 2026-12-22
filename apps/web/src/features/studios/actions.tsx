// A studio's actions as the person does them: from a button on its screens, or from the palette. What came of one is
// said at the foot of the window.
import type { StudioActionResult, StudioInfo } from "@workstation/protocol";
import type { ActionButtonProps } from "@workstation/studio-api";
import { Button } from "@workstation/ui";
import { type ReactNode, useState } from "react";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import { request } from "@/lib/api.ts";
import { notify } from "@/state/notice.ts";

/** Does an action; gives what it said, or fails with why it did not work. */
export async function runAction(
  studio: string,
  name: string,
  args: Record<string, unknown> = {},
): Promise<string> {
  const answer = await request<StudioActionResult>(
    "POST",
    `/api/studios/${studio}/actions/${name}`,
    { args },
  );
  if (!answer.ok) throw new Error(answer.problem);
  if (answer.value.isError === true) throw new Error(answer.value.text);
  return answer.value.text;
}

/** Does an action and says what came of it. */
export async function doAction(
  studio: string,
  name: string,
  args?: Record<string, unknown>,
): Promise<void> {
  try {
    notify({ text: (await runAction(studio, name, args)) || "Done." });
  } catch (error) {
    notify({
      text: error instanceof Error ? error.message : String(error),
      isError: true,
    });
  }
}

/** The button for an action: its own title and icon unless the screen gives others. */
export function ActionButton({
  studio,
  action,
  args,
  children,
}: ActionButtonProps & { studio: StudioInfo }) {
  const [busy, setBusy] = useState(false);
  const found = studio.actions?.find((item) => item.name === action);
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={busy || found === undefined}
      onClick={() => {
        setBusy(true);
        void doAction(studio.id, action, args).finally(() => setBusy(false));
      }}
    >
      {found?.icon === undefined ? null : <NamedIcon name={found.icon} />}
      {(children as ReactNode) ?? found?.title ?? action}
    </Button>
  );
}
