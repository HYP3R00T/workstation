// A studio's tools as a tool group: on in its own project, and elsewhere where someone switches them on.

import type { StudioActionInfo } from "@workstation/protocol";
import type { StudioManifest } from "@workstation/studio-api";
import { messageOf } from "../../../base/shared/errors.ts";
import { given } from "../../../base/shared/given.ts";
import {
  defineExtension,
  defineTool,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import { unsafe } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import type { StudioToolInfo, ToolAnswer } from "../process/wire.ts";

/** More than this is not kept with the call for its card. */
const MOST_DATA = 100_000;

export const groupId = (id: string) => `studio:${id}`;

export const toolStart = (id: string) => `${id.replace(/-/g, "_")}_`;

/** A studio's tool as the model calls it: the studio's id first, so two studios' tools never share a name. */
function studioToolName(id: string, name: string): string {
  return `${toolStart(id)}${name}`;
}

export function toolGroup(
  manifest: StudioManifest,
  projectId: string,
  tools: readonly StudioToolInfo[],
  /** Runs a tool in the studio's process. */
  run: (
    call: { name: string; args: unknown; conversationId: number | undefined },
    signal: AbortSignal | undefined,
  ) => Promise<ToolAnswer>,
): ToolGroupEntry {
  const registrations: ToolRegistration[] = tools.map((tool) =>
    defineTool({
      name: studioToolName(manifest.id, tool.name),
      description: tool.description,
      parameters: unsafe<Record<string, unknown>>(tool.parameters),
      replay: "unsafe",
      ...(tool.returns === undefined
        ? {}
        : { structuredOutputSchema: tool.returns }),
      execute: async (args, api, context) => {
        try {
          const result = await run(
            { name: tool.name, args, conversationId: api.conversationId },
            context.abortSignal,
          );
          const { text, isError = false, data } = result;
          const json = data === undefined ? undefined : JSON.stringify(data);
          return {
            output: [{ type: "text" as const, text }],
            ...(isError ? { isError: true as const } : {}),
            ...(json === undefined || tool.returns === undefined
              ? {}
              : { structuredOutput: JSON.parse(json) }),
            ...(json === undefined || json.length > MOST_DATA
              ? {}
              : { details: { studioData: JSON.parse(json) } }),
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
