// `start_afresh`: an agent whose long conversation no longer helps goes on in an empty one, from a note it writes itself.
// It is pi Durable's handoff: the run goes on, and the older messages stay in the transcript. The note is marked as the
// agent's own words, with Core's quote of the owner's request beside it, so it cannot pass for the owner's.
import { provenance } from "@workstation/protocol";
import { defineExtension, defineTool } from "../../../models/engine/durable.ts";
import { obj, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { agentInput } from "../../tools/agent/child.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";

const freshTool = defineTool({
  name: "start_afresh",
  deferred: true,
  description:
    "Clear your context and go on with the same work from a handoff note, when most of what you have read no longer matters. You keep only the note, the owner's request and your instructions, so write down all that is left to know: the goal, what was decided, what is done, the files, what comes next.",
  parameters: obj({ note: str() }),
  // From a script it would do nothing: only the model's own call can end its context.
  callers: ["model"],
  replay: "safe",
  async execute({ note }, api, context) {
    if (note.trim() === "")
      return {
        output: [{ type: "text", text: "Write the note first." }],
        isError: true,
      };
    const { content } = agentInput(
      note,
      provenance(
        { kind: "agent", conversationId: api.conversationId },
        "notice",
      ),
      await readOwnerRequest(api, context),
    );
    return {
      output: [{ type: "text", text: "Going on from the note." }],
      control: { handoff: content },
    };
  },
});

export function afreshGroup(): ToolGroupEntry {
  return {
    id: "afresh",
    name: "Fresh start",
    description: "Clear a long context and go on from a note.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: freshTool.name,
        label: "Start afresh",
        description:
          "Go on with the same work in an empty context, from a note it writes. Older messages stay in the conversation.",
        enabledByDefault: true,
        card: {
          use: "Long work whose earlier reading no longer matters.",
          avoid:
            "Work that still needs the details above: those are summarized when the context fills up.",
          with: ["search_conversations"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-afresh",
      tools: [freshTool],
    }),
    registrations: [freshTool],
  };
}
