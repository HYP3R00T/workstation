// A studio's tools as a tool group, for the conversations of its own project.

import type { StudioManifest, StudioTool } from "@workstation/studio-api";
import {
  defineExtension,
  defineTool,
  type ToolRegistration,
} from "../engine/durable.ts";
import { unsafe } from "../engine/schema.ts";
import type { ToolGroupEntry } from "../tools/catalog.ts";
import { messageOf } from "./helpers.ts";

export const groupId = (id: string) => `studio:${id}`;

/** A studio's tool as the model calls it: the studio's id first, so two studios' tools never share a name. */
export function studioToolName(id: string, name: string): string {
  return `${id.replace(/-/g, "_")}_${name}`;
}

export function toolGroup(
  manifest: StudioManifest,
  projectId: string,
  tools: StudioTool<Record<string, unknown>>[],
): ToolGroupEntry {
  const registrations: ToolRegistration[] = tools.map((tool) =>
    defineTool({
      name: studioToolName(manifest.id, tool.name),
      description: tool.description,
      parameters: unsafe<Record<string, unknown>>(tool.parameters),
      replay: "unsafe",
      execute: async (args, api, context) => {
        try {
          const result = await tool.run(args as Record<string, unknown>, {
            signal: context.abortSignal,
            conversationId: api.conversationId,
          });
          const text = typeof result === "string" ? result : result.text;
          const isError =
            typeof result === "string" ? false : result.isError === true;
          return {
            output: [{ type: "text" as const, text }],
            ...(isError ? { isError: true as const } : {}),
          };
        } catch (error) {
          return {
            output: [
              {
                type: "text" as const,
                text: `The studio's tool failed: ${messageOf(error)}`,
              },
            ],
            isError: true as const,
          };
        }
      },
    }),
  );
  return {
    id: groupId(manifest.id),
    name: manifest.name,
    description: manifest.description ?? `The ${manifest.name} studio's tools.`,
    kind: "studio",
    needsFolder: false,
    projectId,
    tools: tools.map((tool) => ({
      name: studioToolName(manifest.id, tool.name),
      label: tool.label ?? tool.name,
      description: tool.description,
      enabledByDefault: true,
    })),
    extension: defineExtension({
      name: `workstation-studio-${manifest.id}`,
      tools: registrations,
    }),
    registrations,
  };
}
