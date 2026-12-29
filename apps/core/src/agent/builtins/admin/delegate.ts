// admin_delegate: hands work to a project or to a conversation of its own.

import {
  type ConversationInfo,
  type Provenance,
  provenance,
} from "@workstation/protocol";
import { obj, opt, str } from "../../../models/engine/schema.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";
import { projectFor, projectOfSection } from "./scope.ts";
import { adminTool } from "./tool.ts";

export const adminDelegate = adminTool({
  name: "admin_delegate",
  card: {
    use: "Work that belongs to a project and takes more than a look.",
    avoid: "A question you can answer yourself, or work outside every project.",
    with: ["admin_work", "admin_list"],
  },
  globalOnly: true,
  label: "Delegate",
  summary:
    "Hand project work to its coordinator, a specialist's work to that specialist, and anything else to a conversation of its own.",
  description:
    "Hand project work to that project's coordinator, which decides how to handle it. Name the project when the work belongs to one. Name the agent when the work is one of your specialists'. For other work outside all projects, name an existing standalone conversation or leave the destinations out to create one. The result comes back to you as a report when it ends. Only for the global coordinator.",
  parameters: obj({
    prompt: str({
      description: "Clear task or message for the delegated conversation.",
    }),
    project: opt(
      str({
        description:
          "Project id or name when the work belongs to an existing project.",
      }),
    ),
    agent: opt(
      str({
        description:
          "A specialist's name: the work goes to its one lasting conversation, which knows what it did before.",
      }),
    ),
    conversationId: opt(
      str({
        description:
          "Existing standalone conversation to continue, or a project conversation to reference for its coordinator.",
      }),
    ),
    title: opt(
      str({
        description: "Optional short title for a new standalone conversation.",
      }),
    ),
    followUp: opt(
      str({
        description:
          "For a follow-up on earlier project work: the handoff ID that earlier delegation returned. Core checks it went to the same project's coordinator.",
      }),
    ),
  }),
  replay: "safe",
  act: async (args, w, ops, api, context) => {
    const prompt = args.prompt.trim();
    if (prompt === "") throw new Error("Give a prompt to delegate.");
    // The coordinator is a peer to the conversation it delegates to: its words are a request, never the owner's.
    const from = provenance(ops.senderOf(w.caller), "delegation");

    const referenced = referencedIn(args.conversationId, w);
    const referencedProject = projectOf(referenced, w);
    const projectName = args.project ?? referencedProject;
    if (projectName !== undefined) {
      const project = projectFor(w, projectName);
      if (referenced !== undefined && referencedProject !== project.id)
        throw new Error("The referenced conversation is outside that project.");
      return toProject(
        { project, prompt, referenced, followUp: args.followUp?.trim() },
        w,
        ops,
        from,
        api,
        context,
      );
    }

    const agent = args.agent?.trim();
    if (agent && referenced !== undefined)
      throw new Error("Give agent or conversationId, not both.");
    const title = args.title?.trim();
    const to =
      referenced ??
      (agent
        ? await ops.host.specialists.open(agent, from)
        : await ops.host.conversations.createConversation(
            title ? { title } : {},
            from,
          ));
    const handoff = await api.memo(
      "standalone-delegation-message",
      crypto.randomUUID(),
      context,
    );
    await ops.host.messages.send(
      to.id,
      { clientId: handoff, text: prompt },
      { ...from, handoff },
    );
    const row = await ops.host.work.recordWork({
      title: prompt,
      owner: "worker",
      conversationId: to.id,
      requestedBy: w.caller,
      handoff,
    });
    return `Delegated to ${agent ? `your specialist ${agent}` : referenced === undefined ? "a new conversation" : `conversation "${referenced.title}"`} [conversation:${to.id}] as [work:${row.id}]. Its report wakes you here when it ends.`;
  },
});

type Act = Parameters<Parameters<typeof adminTool>[0]["act"]>;

/** The conversation that was named, if one was. */
function referencedIn(
  given: string | undefined,
  w: Act[1],
): ConversationInfo | undefined {
  if (given === undefined) return undefined;
  const id = Number(given.trim());
  const referenced =
    Number.isInteger(id) && id > 0
      ? w.workspace.conversations.find((c) => c.id === id)
      : undefined;
  if (referenced === undefined || referenced.id === w.caller)
    throw new Error(`No conversation ${given}.`);
  return referenced;
}

/** The project a conversation belongs to. */
function projectOf(
  referenced: ConversationInfo | undefined,
  w: Act[1],
): string | undefined {
  // A worker's conversation belongs to its coordinator's project: work about it goes to that coordinator too.
  const workerParent =
    referenced?.workerOf === undefined
      ? undefined
      : w.workspace.conversations.find((c) => c.id === referenced?.workerOf);
  return (
    referenced?.coordinatorOf ??
    workerParent?.coordinatorOf ??
    projectOfSection(w, workerParent?.sectionId) ??
    projectOfSection(w, referenced?.sectionId)
  );
}

type ForProject = {
  project: ReturnType<typeof projectFor>;
  prompt: string;
  referenced: ConversationInfo | undefined;
  /** The handoff this goes on from. */
  followUp: string | undefined;
};

/** Hands work to a project's coordinator. */
async function toProject(
  { project, prompt, referenced, followUp }: ForProject,
  w: Act[1],
  ops: Act[2],
  from: Provenance,
  api: Act[3],
  context: Act[4],
): Promise<string> {
  const coordinator = await ops.host.coordinators.openProjectCoordinator(
    project.id,
    {},
  );
  const task =
    referenced === undefined || referenced.id === coordinator.id
      ? prompt
      : `${prompt}\n\nRelated conversation [conversation:${referenced.id}].`;
  if (
    followUp !== undefined &&
    followUp !== "" &&
    !(await ops.isHandoff(coordinator.id, followUp))
  )
    throw new Error(
      `Handoff ${followUp} was not sent to ${project.name}'s coordinator. Leave followUp out for new work.`,
    );
  const handoff = await api.memo(
    "project-delegation-message",
    crypto.randomUUID(),
    context,
  );
  // Core carries the owner's own words beside the handoff as a read-only quote, when they directly precede it.
  const owner = await readOwnerRequest(api, context);
  await ops.host.messages.send(
    coordinator.id,
    { clientId: handoff, text: task },
    {
      ...from,
      handoff,
      ...(followUp === undefined || followUp === ""
        ? {}
        : { relatesTo: followUp }),
      ...(owner?.entryId === undefined
        ? {}
        : {
            reference: {
              conversationId: owner.conversationId,
              entryId: owner.entryId,
              text: owner.text,
            },
          }),
    },
  );
  const row = await ops.host.work.recordWork({
    title: prompt,
    owner: "lead",
    projectId: project.id,
    conversationId: coordinator.id,
    requestedBy: w.caller,
    handoff,
    ...(followUp === undefined || followUp === "" ? {} : { followUp }),
  });
  return `Delegated to project "${project.name}" coordinator "${coordinator.title}" [conversation:${coordinator.id}] as [work:${row.id}]. Handoff ID: ${handoff}. Give the owner a short acknowledgement naming the project; its coordinator posts the result here when it is done or blocked.`;
}
