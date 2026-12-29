// Releasing the newest dev version as the stable one, which everyone with Workstation gets: only on the person's yes, who
// also picks which number goes up.
import type { Candidate } from "../../../install/lifecycle/stable.ts";
import { askPerson, WAITING } from "../agree.ts";
import type { AdminOps } from "./ops.ts";
import {
  refusal,
  type ToolApi,
  type ToolContext,
  type ToolResult,
  text,
} from "./tool.ts";

/** Enough to know which one it is; all of it is on GitHub. */
const NOTES = 3000;

const MEANS = {
  patch: "Patch: only fixes.",
  minor: "Minor: something new.",
  major: "Major: what people do today has to change.",
};

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export async function askRelease(
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<ToolResult> {
  let next: Candidate;
  try {
    // The yes is for the one on the card, also when a newer dev version comes meanwhile: GitHub then refuses it.
    next = JSON.parse(
      await api.memo(
        "workstation.release",
        JSON.stringify(await ops.stable()),
        context,
      ),
    ) as Candidate;
  } catch (error) {
    return refusal(why(error));
  }
  const said = await askPerson(
    {
      title: `Release ${next.version} as the stable version?`,
      message: `It is published on GitHub for everyone, and cannot be taken back from those who got it.\n\n${next.notes.slice(0, NOTES)}`,
      kind: "single",
      options: [
        ...next.choices.map(({ level, version, suggested }) => ({
          id: level,
          label: `Release as ${version}`,
          reason: `${MEANS[level]}${suggested ? " The changes call for this one." : ""}`,
          effect: "approve" as const,
        })),
        { id: "no", label: "Not now", effect: "decline" as const },
      ],
    },
    "GitHub, under Actions, Release",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  const choice = next.choices.find(({ level }) => level === said.picked);
  if (choice === undefined) return refusal("They picked no version.");
  try {
    return text(
      `The owner chose ${choice.version}. ${await ops.releaseStable(next.version, choice.level)}`,
    );
  } catch (error) {
    return refusal(why(error));
  }
}
