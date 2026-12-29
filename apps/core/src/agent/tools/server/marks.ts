// What the owner agreed to of a server: a mark for each tool as it was offered then, so a change asks again.
import { sha256 } from "../../../base/shared/fingerprint.ts";
import type { Tool } from "../../../models/engine/mcp.ts";

/** What a server offered last, and the mark of each tool the owner agreed to. */
export type Kept = { tools: Tool[]; agreed?: Record<string, string> };

const markOf = (tool: Tool): string => {
  const { name, title, description, inputSchema, outputSchema: gives } = tool;
  const all = [
    name,
    title,
    description,
    inputSchema,
    ...(gives ? [gives] : []),
  ];
  return sha256(JSON.stringify(all));
};
export const marks = (tools: readonly Tool[]): Record<string, string> =>
  Object.fromEntries(tools.map((tool) => [tool.name, markOf(tool)]).sort());
export const listMark = (tools: readonly Tool[] | undefined): string =>
  tools === undefined ? "" : sha256(JSON.stringify(marks(tools)));

/** What is different from the tools the owner agreed to. */
export function difference({ tools, agreed }: Kept): string | undefined {
  if (agreed === undefined) return undefined;
  const now = marks(tools);
  const say = (what: string, names: string[]) =>
    names.length === 0 ? [] : [`${what}: ${names.join(", ")}`];
  const parts = [
    ...say(
      "New",
      Object.keys(now).filter((name) => agreed[name] === undefined),
    ),
    ...say(
      "Changed",
      Object.keys(now).filter(
        (name) => agreed[name] !== undefined && agreed[name] !== now[name],
      ),
    ),
    ...say(
      "Gone",
      Object.keys(agreed).filter((name) => now[name] === undefined),
    ),
  ];
  return parts.length === 0
    ? undefined
    : `Its tools changed. ${parts.join(". ")}.`;
}
