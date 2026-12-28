// admin_delegate: hands work to a project or to a conversation of its own.

import { type ConversationInfo, provenance } from "@workstation/protocol";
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
    "Hand project work to its coordinator, or send standalone work to a conversation.",
  description:
    "Hand project work to that project's coordinator, which decides how to handle it. Name the project when the work belongs to one. For work outside all projects, name an existing standalone conversation or leave both destinations out to create one. Only for the global coordinator.",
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

    let referenced: ConversationInfo | undefined;
    if (args.conversationId !== undefined) {
      const id = Number(args.conversationId.trim());
      referenced =
        Number.isInteger(id) && id > 0
          ? w.workspace.conversations.find((c) => c.id === id)
          : undefined;
      if (referenced === undefined || referenced.id === w.caller)
        throw new Error(`No conversation ${args.conversationId}.`);
    }

    // A worker's conversation belongs to its coordinator's project: work about it goes to that coordinator too.
    const workerParent =
      referenced?.workerOf === undefined
        ? undefined
        : w.workspace.conversations.find((c) => c.id === referenced?.workerOf);
    const referencedProject =
      referenced?.coordinatorOf ??
      workerParent?.coordinatorOf ??
      projectOfSection(w, workerParent?.sectionId) ??
      projectOfSection(w, referenced?.sectionId);
    const projectName = args.project ?? referencedProject;
    if (projectName !== undefined) {
      const project = projectFor(w, projectName);
      if (referenced !== undefined && referencedProject !== project.id)
        throw new Error("The referenced conversation is outside that project.");
      const coordinator = await ops.host.coordinators.openProjectCoordinator(
        project.id,
        {},
      );
      const task =
        referenced === undefined || referenced.id === coordinator.id
          ? prompt
          : `${prompt}\n\nRelated conversation [conversation:${referenced.id}].`;
      const followUp = args.followUp?.trim();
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

    if (referenced !== undefined) {
      await ops.host.messages.send(
        referenced.id,
        { clientId: crypto.randomUUID(), text: prompt },
        from,
      );
      return `Sent to conversation "${referenced.title}" [conversation:${referenced.id}].`;
    }

    const title = args.title?.trim();
    const created = await ops.host.conversations.createConversation(
      {
        ...(title ? { title } : {}),
        message: { clientId: crypto.randomUUID(), text: prompt },
      },
      from,
    );
    const row = await ops.host.work.recordWork({
      title: prompt,
      owner: "worker",
      conversationId: created.id,
      requestedBy: w.caller,
    });
    return `Delegated to new conversation "${created.title}" [conversation:${created.id}] as [work:${row.id}].`;
  },
});
