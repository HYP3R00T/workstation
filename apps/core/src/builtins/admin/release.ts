// Releasing the newest dev version as the stable one, which everyone with Workstation gets: only on the person's yes, who
// also picks which number goes up.
import { obj } from "../../engine/schema.ts";
import type { Candidate } from "../../lifecycle/stable.ts";
import { askPerson, WAITING } from "../agree.ts";
import { adminTool, refusal, text } from "./tool.ts";

/** Enough to know which one it is; all of it is on GitHub. */
const NOTES = 3000;

const MEANS = {
  patch: "Patch: only fixes.",
  minor: "Minor: something new.",
  major: "Major: what people do today has to change.",
};

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const adminRelease = adminTool({
  name: "admin_release",
  deferred: true,
  globalOnly: true,
  label: "Release a stable version",
  summary:
    "Release the newest dev version of Workstation as the stable version for everyone, after you confirm and pick patch, minor or major.",
  description:
    "Release the newest dev version of Workstation as the stable version, which everyone on Stable then gets: GitHub publishes its commit under the stable version. Use it only when the owner says that it proved itself. They pick patch, minor or major on a card first, always; the card says which one the changes call for. Every merge into the main branch makes a dev version by itself; this makes none.",
  parameters: obj({}),
  replay: "unsafe",
  first: async (_args, ops, api, context) => {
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
  },
  act: async () => {
    throw new Error("It was asked already.");
  },
});
