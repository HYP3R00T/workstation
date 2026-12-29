// Releasing the stable version that dev holds, which everyone with Workstation gets: only on the person's yes, who reads its
// part of the changelog on the card.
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

/** They read all of it before their yes, so none of it is left out. */
const NOTES = 6000;

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export async function askRelease(
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<ToolResult> {
  let next: Candidate;
  try {
    // The yes is for the commit on the card: the merge refuses when dev moved on meanwhile.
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
  if (next.notes.length > NOTES)
    return refusal(
      `The part of CHANGELOG.md on ${next.version} is too long for the card: ${next.notes.length} letters of at most ${NOTES}. Shorten it to what people notice, commit that, and ask again.`,
    );
  const said = await askPerson(
    {
      title: `Release ${next.version} as the stable version?`,
      message: `It is published on GitHub for everyone, and cannot be taken back from those who got it. This is what they will read:\n\n${next.notes}`,
      kind: "confirm",
    },
    "GitHub, by merging dev into main",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  const { id: work } = await ops.host.work.recordWork({
    title: `Release ${next.version} as the stable version`,
    owner: "athena",
    requestedBy: Number(api.conversationId),
    state: "running",
  });
  try {
    return text(
      `The owner said yes. ${await ops.merge({ action: "now", work, release: next.commit })} Once it is merged, GitHub makes the release, for some minutes: see how that went with \`gh run list --workflow release.yml\`, and tell the owner.`,
    );
  } catch (error) {
    await ops.host.work.settleWork(
      (row) => row.id === work,
      "failed",
      why(error),
    );
    return refusal(why(error));
  }
}
