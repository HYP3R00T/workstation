// Starting and ending an agent that works for Athena: an agent file that gets a lasting conversation, and a schedule if wanted.
import { provenance } from "@workstation/protocol";
import { namedPlainly } from "../../../models/claude-code/connections/services.ts";
import { askPerson, WAITING } from "../agree.ts";
import { scheduling } from "../lent.ts";
import { describeWhen } from "../schedule/next.ts";
import type { AdminOps } from "./ops.ts";
import type { Where } from "./scope.ts";
import {
  refusal,
  type ToolApi,
  type ToolContext,
  type ToolResult,
} from "./tool.ts";

type Start = {
  name: string;
  schedule?: string | undefined;
  prompt?: string | undefined;
};

function onlyAthena(w: Where): void {
  if (w.scope.kind !== "global")
    throw new Error(
      "Only the global coordinator starts and ends agents that work for her.",
    );
}

export async function startAgent(
  args: Start,
  w: Where,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<string | ToolResult> {
  onlyAthena(w);
  const agent = await ops.host.team.file(args.name);
  const rule = args.schedule?.trim();
  const prompt = args.prompt?.trim();
  if ((rule ? 1 : 0) + (prompt ? 1 : 0) === 1)
    throw new Error("Give schedule and prompt together, or neither.");
  const schedule =
    rule && prompt
      ? {
          when: {
            kind: "cron" as const,
            expression: rule,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
          prompt,
        }
      : undefined;
  if (schedule !== undefined)
    await scheduling.scheduler?.preview(schedule.when);
  const asked = {
    title: `Start the agent ${agent.name}?`,
    message: [
      agent.description,
      schedule === undefined
        ? "It works when Athena hands it something."
        : `Its schedule: ${describeWhen(schedule.when)}. ${prompt}`,
      agent.tools === undefined
        ? "Its file lets it use every tool that is on, but none of your connected services."
        : `Its file lets it use only: ${[...agent.tools, ...(agent.on ?? [])].map((name) => (name.startsWith("mcp__") ? namedPlainly(name) : name)).join(", ") || "no tools"}.`,
      "It reports to Athena. You can end it at any time by telling her.",
    ].join("\n\n"),
    kind: "confirm" as const,
    cardOnly: true,
  };
  const said = await askPerson(
    asked,
    "a conversation with Athena",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  if (JSON.stringify(said.question) !== JSON.stringify(asked))
    return refusal(
      `${agent.name} is not what it was when you asked. Ask again.`,
    );
  const { id } = await ops.host.team.start(
    agent.name,
    provenance(ops.senderOf(w.caller), "delegation"),
    schedule,
  );
  return schedule === undefined
    ? `${agent.name} works for you now [conversation:${id}]. Hand it work with admin_delegate (agent).`
    : `${agent.name} works for you now [conversation:${id}] and starts ${describeWhen(schedule.when)}. What it finds wakes you here. For a first look now, hand it that with admin_delegate (agent).`;
}

export async function endAgent(
  name: string,
  w: Where,
  ops: AdminOps,
): Promise<string> {
  onlyAthena(w);
  const { scheduled } = await ops.host.team.end(name);
  return `Ended ${name}: its conversation is archived${scheduled ? " and its schedule is gone" : ""}. Its agent file stays.`;
}
