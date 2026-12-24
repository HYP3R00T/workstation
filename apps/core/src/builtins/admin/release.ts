// Releasing a beta as the stable version, which everyone with Workstation gets: only on the person's yes.
import { obj, opt, str } from "../../engine/schema.ts";
import type { Beta } from "../../lifecycle/stable.ts";
import { askPerson, WAITING } from "../agree.ts";
import { adminTool, refusal, text } from "./tool.ts";

/** Enough to know which one it is; all of it is on GitHub. */
const NOTES = 3000;

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const adminRelease = adminTool({
  name: "admin_release",
  deferred: true,
  globalOnly: true,
  label: "Release a stable version",
  summary:
    "Release a beta of Workstation as the stable version for everyone, after you confirm.",
  description:
    "Release a beta of Workstation as the stable version, which everyone on Stable then gets: GitHub publishes the beta's commit under the stable version. Use it only when the owner says a beta proved itself. They confirm on a card first, always. Every merge into the main branch makes a beta by itself; this makes none.",
  parameters: obj({
    beta: opt(
      str({
        description: "The beta, such as 0.2.0-beta.4. Without it, the newest.",
      }),
    ),
  }),
  replay: "unsafe",
  first: async (args, ops, api, context) => {
    let beta: Beta;
    try {
      // The yes is for the one on the card, also when a newer beta comes meanwhile.
      beta = JSON.parse(
        await api.memo(
          "workstation.release",
          JSON.stringify(await ops.beta(args.beta)),
          context,
        ),
      ) as Beta;
    } catch (error) {
      return refusal(why(error));
    }
    const said = await askPerson(
      {
        title: `Release ${beta.version} as the stable version ${beta.stable}?`,
        message: `It is published on GitHub for everyone, and cannot be taken back from those who got it.\n\n${beta.notes.slice(0, NOTES)}`,
        kind: "confirm",
      },
      "GitHub, under Actions, Release",
      api,
      context,
    );
    if (said.kind === "wait") return WAITING;
    if (said.kind === "no") return refusal(said.why);
    try {
      return text(
        `The owner said yes. ${await ops.releaseStable(beta.version)}`,
      );
    } catch (error) {
      return refusal(why(error));
    }
  },
  act: async () => {
    throw new Error("It was asked already.");
  },
});
