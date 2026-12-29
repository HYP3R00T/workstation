// Starting and ending one of Athena's specialists: an agent file that gets a lasting conversation, and times to look.
import { provenance } from "@workstation/protocol";
import { SAY_NOTHING_NEW } from "../../../base/shared/nothing-new.ts";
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

type Hire = {
  name: string;
  looks?: string | undefined;
  prompt?: string | undefined;
};

/** What its last line says, so that a look that found nothing wakes nobody. */
const QUIET = `Bring only what is new since your last look and worth Athena's time. ${SAY_NOTHING_NEW}`;

export async function hireSpecialist(
  args: Hire,
  w: Where,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<string | ToolResult> {
  if (w.scope.kind !== "global")
    throw new Error("Only the global coordinator has specialists.");
  const agent = await ops.host.specialists.file(args.name);
  const looks = args.looks?.trim();
  const prompt = args.prompt?.trim();
  if ((looks ? 1 : 0) + (prompt ? 1 : 0) === 1)
    throw new Error("Give looks and prompt together, or neither.");
  const when =
    looks && prompt
      ? {
          kind: "cron" as const,
          expression: looks,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }
      : undefined;
  if (when !== undefined) await scheduling.scheduler?.preview(when);
  const asked = {
    title: `Start the specialist ${agent.name}?`,
    message: [
      agent.description,
      when === undefined
        ? "It works when Athena hands it something."
        : `It looks by itself: ${describeWhen(when)}. ${prompt}`,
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
  const { id } = await ops.host.specialists.open(
    agent.name,
    provenance(ops.senderOf(w.caller), "delegation"),
  );
  const { scheduler } = scheduling;
  for (const old of looksOf(id)) await scheduler?.remove(old.id);
  if (when === undefined || scheduler === undefined)
    return `${agent.name} is one of your specialists now [conversation:${id}]. Hand it work with admin_delegate (agent).`;
  await scheduler.create({
    title: `${agent.name.charAt(0).toUpperCase()}${agent.name.slice(1)} looks around`,
    prompt: `${prompt}\n\n${QUIET}`,
    when,
    where: { kind: "conversation", conversationId: id },
    missed: "run",
  });
  return `${agent.name} is one of your specialists now [conversation:${id}] and looks ${describeWhen(when)}. What it finds wakes you here. For a first look now, hand it that with admin_delegate (agent).`;
}

/** The schedules a specialist's conversation has. */
const looksOf = (id: number) =>
  (scheduling.scheduler?.list() ?? []).filter(
    ({ where }) => where.kind === "conversation" && where.conversationId === id,
  );

export async function endSpecialist(
  name: string,
  w: Where,
  ops: AdminOps,
): Promise<string> {
  if (w.scope.kind !== "global")
    throw new Error("Only the global coordinator has specialists.");
  const found = ops.host.specialists
    .all()
    .find((item) => item.agent === name.trim());
  if (found === undefined) throw new Error(`You have no specialist ${name}.`);
  const looks = looksOf(found.id);
  for (const { id } of looks) await scheduling.scheduler?.remove(id);
  await ops.host.conversations.updateConversation(found.id, { archived: true });
  return `Ended ${name}: its conversation is archived${looks.length === 0 ? "" : " and it no longer looks by itself"}. Its agent file stays.`;
}
