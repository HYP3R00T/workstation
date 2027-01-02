// What Workstation decides for a session of Claude Code's, put together from what the conversations tell about
// themselves (conversation/claude-code/claude-ops.ts).

import type { FoundSkill } from "../../../base/shared/found-skill.ts";
import { room } from "../../../safety/fence/room.ts";
import type { LookedAt } from "../../programs/program.ts";
import type { Place } from "../connections/connections.ts";
import { mayUse, type Services } from "../connections/services.ts";
import type { HelperDid } from "../helpers/helper-steps.ts";
import type { HelperAgents } from "../helpers/helpers.ts";
import { whyNotStarted } from "../helpers/helpers.ts";
import type { Start } from "./launch.ts";
import { shownAs } from "./names.ts";
import { notInItsFile } from "./notes.ts";
import { aboutFence, failedIn, type Prepare, readyStep } from "./reach.ts";
import type { Behind } from "./under-way.ts";

/** What the owner's hooks say to a step a helper is about to take. */
export type HelperSays = {
  /** Why it may not. */
  why?: string;
  /** The arguments it runs with instead, by Workstation's names. */
  args?: Record<string, unknown>;
  add?: string[];
};

/** What Workstation decides for a session: read at each step, so a changed switch or yes counts at once. */
export type Guard = {
  /** The input a step may run with, such as a command inside the fence. Throws with the reason where it may not run. */
  prepare: Prepare;
  /** What to add to a step's result, such as that the fence was in its way. */
  remark(
    tool: string,
    input: Record<string, unknown>,
    said: string,
  ): string | undefined;
  /** Whether this is a helper whose file has it start others, and the step does. */
  leads(helper: string, tool: string): boolean;
  /** What its file and the owner's hooks say to a step of one of Claude Code's own helpers. */
  helperStep(
    helper: string,
    tool: string,
    input: Record<string, unknown>,
  ): Promise<HelperSays>;
  /** Has the owner's hooks look at what a step came to. */
  looked(
    tool: string,
    input: Record<string, unknown>,
    said: string,
    failed: boolean,
    helper: string | undefined,
  ): Promise<LookedAt | undefined>;
  /** Whether a hook of the owner's holds up a summary that is not needed yet. */
  holdsUp(): Promise<boolean>;
  /** What it does not bring back itself after a summary, in a session that began then. */
  afterSummary(began: number): Promise<string | undefined>;
  helperDid: HelperDid;
  /** Whether a message waits that is to join the work under way. */
  steered(): Promise<boolean>;
  /** What goes on behind the turn changed. */
  behindChanged(): void;
  /** Claude Code ended by itself, and this with it. */
  cutOff(behind: readonly Behind[]): void;
  /** Something that went on in the background ended, and it was said to nobody yet. */
  ended(id: string, said: string): void;
  mask(text: string): string;
  /** Whether a tool of Workstation's is rarely used, so that Claude Code looks it up instead of getting it whole. */
  rare(name: string): boolean;
};

/** A helper's step, by Workstation's names, and what it came to. */
type HelperStep = {
  helper: string;
  tool: string;
  args: Record<string, unknown>;
  outcome: "done" | "failed" | "refused";
  said: string;
};

/** What the conversations tell about themselves. Set once they are open. */
export type ClaudeOps = {
  /** Finds out what the rest needs to know of a conversation: before anything else is asked of it. */
  knows(conversation: number): Promise<void>;
  /** The account the owner chose for it alone; undefined where it follows the one in use. */
  account(conversation: number): string | undefined;
  /** Whether it is a helper that is seldom told more once it has answered, so its process need not wait long. */
  passing(conversation: number): boolean;
  /** Where a conversation works, and the owner's secrets for it. */
  place(conversation: number): {
    folder: string;
    secrets: Readonly<Record<string, string>>;
  };
  /** Its project and the switches there, for what Claude Code brings. */
  brings(conversation: number): Place;
  /** What the agent it became may use of the services Claude Code is connected to. */
  services(conversation: number): Promise<Services>;
  /** The skills switched on for it that Claude Code runs itself, but for those of plugins. */
  skills(conversation: number): Promise<readonly FoundSkill[]>;
  /** The owner's choice of when its older messages become a summary, for a model with this context window. */
  summaries(conversation: number, window: number): Start["summaries"];
  /**
   * What it needs again once older messages are only in short: skills in use, files and what still runs. Claude Code
   * brings back the skills it ran itself from `bringsBack` on; a new session brings none.
   */
  afterSummary(
    conversation: number,
    about: { window: number; bringsBack?: number },
  ): Promise<string | undefined>;
  /** The tools a helper of this conversation may use, by Workstation's names. */
  helperTools(conversation: number): Promise<ReadonlySet<string>>;
  /** The agents switched on for this conversation, which its Claude Code can start as helpers. */
  agents(conversation: number): Promise<HelperAgents>;
  /** The owner's hooks on a step one of Claude Code's own helpers takes. */
  helperStep(
    conversation: number,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<HelperSays>;
  /** The owner's hooks on what a step came to. */
  looked(
    conversation: number,
    step: {
      tool: string;
      arguments: Record<string, unknown>;
      result: string;
      failed: boolean;
    },
    helper: string | undefined,
  ): Promise<LookedAt | undefined>;
  /** Whether a hook of the owner's looks at what commands print, and may change it. */
  looksAt(conversation: number, tool: string): Promise<boolean>;
  /** Whether a hook of the owner's holds up a summary Claude Code is about to make by itself. */
  holdsUp(conversation: number): Promise<boolean>;
  /** A step one of its helpers took, or was not let to. */
  helperDid(conversation: number, step: HelperStep): void;
  /** Whether a message waits that is to join the work under way. */
  steered(conversation: number): Promise<boolean>;
  /** Whether it hands work to agents of Workstation's, with `agent`, and has no helpers inside Claude Code. */
  threads(conversation: number): boolean;
  /** What goes on behind some conversation's turn changed. */
  behindChanged(): void;
  /** What went on behind its turn was cut off, by a restart or with its Claude Code. */
  cutOff(conversation: number, behind: readonly Behind[]): void;
  /** Something moved to the background ended while its conversation was quiet. */
  ended(conversation: number, id: string, said: string): void;
  mask(text: string): string;
  rare(tool: string): boolean;
};

export function guardFor(
  ops: ClaudeOps,
  conversation: number,
  start: Start,
  shorten: (command: string) => Promise<string | undefined>,
): Guard {
  const where = { folder: start.cwd, conversation };
  return {
    prepare: async (tool, input, say) => {
      if (!mayUse(start.services, tool)) throw new Error(notInItsFile(tool));
      const why = whyNotStarted(tool, input, start.agents);
      if (why !== undefined) throw new Error(why);
      // Its own helpers start inside it, where Workstation's queue of background work does not reach.
      if (tool === "Agent")
        await room.enters(ops.brings(conversation).project?.id, () =>
          say?.("Waiting for memory"),
        );
      return readyStep(tool, input, where, {
        secrets: ops.place(conversation).secrets,
        looked: tool === "Bash" && (await ops.looksAt(conversation, "bash")),
        shorten,
      });
    },
    remark: (tool, input, said) =>
      aboutFence(tool, input, said, Date.now() - 1000, where),
    leads: (helper, tool) =>
      tool === "agent" &&
      start.agents.agents[helper]?.tools?.includes("Agent") === true,
    helperStep: async (helper, tool, input) => {
      const services = start.agents.services?.[helper];
      if (services !== undefined && !mayUse(services, tool))
        return { why: notInItsFile(tool) };
      const as = shownAs(tool, input);
      return as === undefined
        ? {}
        : ops.helperStep(conversation, as.name, as.args);
    },
    looked: async (tool, input, said, failed, helper) => {
      const as = shownAs(tool, input);
      return as === undefined
        ? undefined
        : ops.looked(
            conversation,
            {
              ...{ tool: as.name, arguments: as.args },
              ...{ result: said, failed },
            },
            helper,
          );
    },
    holdsUp: () => ops.holdsUp(conversation),
    afterSummary: (began) =>
      ops.afterSummary(conversation, {
        ...{ window: start.room, bringsBack: began },
      }),
    helperDid: (helper, tool, input, came) => {
      const as = shownAs(tool, input);
      if (as === undefined) return;
      ops.helperDid(conversation, {
        ...{ helper, tool: as.name, args: as.args },
        ...came,
        ...(tool === "Bash" && came.outcome === "done" && failedIn(came.said)
          ? { outcome: "failed" as const }
          : {}),
      });
    },
    steered: () => ops.steered(conversation),
    behindChanged: () => ops.behindChanged(),
    cutOff: (behind) => ops.cutOff(conversation, behind),
    ended: (id, said) => ops.ended(conversation, id, said),
    mask: (said) => ops.mask(said),
    rare: (name) => ops.rare(name),
  };
}
