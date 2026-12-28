// The `show_artifact` tool: puts a page the agent wrote beside the chat, and tells the agent how it looks and what looks
// broken in it, on a desktop and on a phone. The design is docs/designs/artifacts.md.
import { ARTIFACT_TOOL, shownArtifact } from "@workstation/protocol";
import type { Artifacts } from "../../../apps/artifacts/artifacts.ts";
import { messageOf } from "../../../base/shared/errors.ts";
import { defineExtension, defineTool } from "../../../models/engine/durable.ts";
import { obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { refusal } from "../studios/look.ts";
import { look } from "./look.ts";

/** What Core lends the tool. Set while Core runs. */
export const artifactTools: { artifacts: Artifacts | undefined } = {
  artifacts: undefined,
};

const showArtifact = defineTool({
  name: ARTIFACT_TOOL,
  deferred: true,
  description:
    "Show the person a page to look at and talk about, beside the chat: a mock-up, a design in a few versions, slides, an explanation, a comparison, a document. It is temporary and in no project. Write one HTML file with everything in it, or for a document to read a Markdown file, which is laid out for you, in your scratch folder and never in the project, then give its path here. You get a picture of it, and what looks broken at desktop and phone size: mend that first. To change it, edit the same file and show it again, which makes its next version. The person can point at a part and say what to change. Read the skill `artifact` before you write the first one.",
  parameters: obj({
    file: str({ description: "The path of the .html or .md file." }),
    title: opt(
      str({
        description: "What it is, in a few words. Needed the first time.",
      }),
    ),
    note: opt(
      str({ description: "What is new in this version, in a few words." }),
    ),
    picture: opt(
      oneOf(["desktop", "phone"], {
        description: "The size of the picture you get. Desktop if absent.",
      }),
    ),
  }),
  replay: "safe",
  execute: async (args, api, context) => {
    const { artifacts } = artifactTools;
    if (artifacts === undefined) return refusal("Artifacts are not running.");
    try {
      const { artifact, version, same } = await artifacts.show({
        conversationId: Number(api.conversationId),
        file: args.file.trim(),
        title: args.title,
        note: args.note,
      });
      const said = [
        shownArtifact(artifact.id, version),
        same
          ? "It is as it was before, so this is no new version."
          : "The person has it beside the chat.",
      ];
      const seen = await look(
        `/api/artifacts/${artifact.id}/pages/${version}`,
        context.abortSignal,
      ).catch((error: unknown) => {
        said.push(`No picture of it: ${messageOf(error)}`);
        return undefined;
      });
      if (seen !== undefined) {
        // The person may have deleted it meanwhile.
        await artifacts
          .addPicture(artifact.id, version, seen.desktop)
          .catch(() => {});
        said.push(
          ...(seen.trouble.length === 0
            ? ["Nothing looks broken to a program, at either size."]
            : seen.trouble),
        );
      }
      return {
        output: [
          { type: "text" as const, text: said.join("\n") },
          ...(seen === undefined
            ? []
            : [
                {
                  type: "image" as const,
                  mimeType: "image/png",
                  data: args.picture === "phone" ? seen.phone : seen.desktop,
                },
              ]),
        ],
      };
    } catch (error) {
      return refusal(messageOf(error));
    }
  },
});

export function artifactsGroup(): ToolGroupEntry {
  return {
    id: "artifacts",
    name: "Artifacts",
    description:
      "Show you a page to look at and talk about, such as a mock-up, slides or a document, outside your project.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: ARTIFACT_TOOL,
        label: "Show an artifact",
        description: "Put a page beside the chat, and change it as you say.",
        enabledByDefault: true,
        card: {
          use: "Something to look at before it is made for real, or that a picture says better: a mock-up, two designs to choose from, slides, a document to read and discuss.",
          avoid:
            "A small table or chart: show_card. A page of the project itself: browser. A place to work: a studio.",
          with: ["artifact"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-artifacts",
      tools: [showArtifact],
    }),
    registrations: [showArtifact],
  };
}
