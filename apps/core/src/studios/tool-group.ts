// A studio's tools as a tool group: on in its own project, and elsewhere where someone switches them on.

import type { StudioActionInfo } from "@workstation/protocol";
import type { StudioManifest, ToolResult } from "@workstation/studio-api";
import {
  defineExtension,
  defineTool,
  type ToolRegistration,
} from "../engine/durable.ts";
import { unsafe } from "../engine/schema.ts";
import { messageOf } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import type { ToolGroupEntry } from "../tools/catalog.ts";
import type { StudioToolInfo } from "./wire.ts";

export const groupId = (id: string) => `studio:${id}`;

/** A studio's tool as the model calls it: the studio's id first, so two studios' tools never share a name. */
function studioToolName(id: string, name: string): string {
  return `${id.replace(/-/g, "_")}_${name}`;
}

export function toolGroup(
  manifest: StudioManifest,
  projectId: string,
  tools: readonly StudioToolInfo[],
  /** Runs a tool in the studio's process. */
  run: (
    call: { name: string; args: unknown; conversationId: number | undefined },
    signal: AbortSignal | undefined,
  ) => Promise<ToolResult>,
): ToolGroupEntry {
  const registrations: ToolRegistration[] = tools.map((tool) =>
    defineTool({
      name: studioToolName(manifest.id, tool.name),
      description: tool.description,
      parameters: unsafe<Record<string, unknown>>(tool.parameters),
      replay: "unsafe",
      execute: async (args, api, context) => {
        try {
          const result = await run(
            { name: tool.name, args, conversationId: api.conversationId },
            context.abortSignal,
          );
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
      ...given({ card: manifest.card }),
    })),
    extension: defineExtension({
      name: `workstation-studio-${manifest.id}`,
      tools: registrations,
    }),
    registrations,
  };
}

/** The tools the person can use too, for buttons and the palette. */
export function actionsOf(
  tools: readonly StudioToolInfo[],
): StudioActionInfo[] {
  return tools.flatMap(({ name, label = name, parameters, action }) =>
    action === undefined
      ? []
      : [
          {
            name,
            title: label,
            ...given({ icon: action.icon }),
            palette:
              action.palette !== false &&
              ((parameters.required as unknown[] | undefined) ?? []).length ===
                0,
          },
        ],
  );
}
