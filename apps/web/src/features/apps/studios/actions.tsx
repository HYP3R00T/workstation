// A studio's actions as the person does them: from a button on its screens, or from the palette. What came of one is
// said at the foot of the window.
import type { StudioActionResult, UndoStudio } from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { notify } from "@/state/news/notice.ts";

/** Does an action; gives what it said, or fails with why it did not work. */
export async function runAction(
  studio: string,
  name: string,
  args: Record<string, unknown> = {},
): Promise<StudioActionResult> {
  const answer = await request<StudioActionResult>(
    "POST",
    `/api/studios/${studio}/actions/${name}`,
    { args },
  );
  if (!answer.ok) throw new Error(answer.problem);
  if (answer.value.isError === true) throw new Error(answer.value.text);
  return answer.value;
}

/** Does an action and says what came of it. */
export async function doAction(
  studio: string,
  name: string,
  args?: Record<string, unknown>,
): Promise<void> {
  try {
    const { text, step } = await runAction(studio, name, args);
    notify({
      text: text || "Done.",
      ...(step === undefined
        ? {}
        : {
            action: { label: "Undo", run: () => void undo(studio, { step }) },
          }),
    });
  } catch (error) {
    notify({
      text: error instanceof Error ? error.message : String(error),
      isError: true,
    });
  }
}

/** Takes back a change to a studio's data, or does it again, and says so. */
export async function undo(
  studio: string,
  which: UndoStudio = {},
): Promise<void> {
  const answer = await request<StudioActionResult>(
    "POST",
    `/api/studios/${studio}/undo`,
    which,
  );
  notify(
    answer.ok
      ? {
          text: answer.value.text,
          ...(answer.value.isError === true ? { isError: true } : {}),
        }
      : { text: answer.problem, isError: true },
  );
}
