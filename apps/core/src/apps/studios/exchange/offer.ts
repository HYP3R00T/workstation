// Where a studio's tools are offered: always in its own project, and in the projects, or everywhere, the owner or an
// agent switched them on. These are the same switches as every tool's.
import type { ToolGroup } from "@workstation/protocol";
import { RequestError } from "../../../base/shared/errors.ts";
import type { ConversationHost } from "../../../conversation/host.ts";
import { groupId, toolStart } from "./tool-group.ts";

const toolsOf = (host: ConversationHost, id: string): string[] =>
  (
    host.tools
      .toolCatalog()
      .groups.find((group: ToolGroup) => group.id === groupId(id))?.tools ?? []
  ).map((tool) => tool.name);

/** Its tools, and where else than in its own project they are on. */
export function offeredIn(
  host: ConversationHost,
  id: string,
): { tools: string[]; where: string[] } {
  const tools = toolsOf(host, id);
  const { defaults } = host.tools.toolCatalog();
  return {
    tools,
    where: tools.some((name) => defaults[name] === true)
      ? ["everywhere"]
      : host
          .workspace()
          .projects.filter(
            (project) =>
              project.studio !== id &&
              tools.some((name) => project.tools?.[name] === true),
          )
          .map((project) => project.name),
  };
}

/** Takes its switches away everywhere, also while it does not run: another of the same id starts with none. */
export async function unoffer(host: ConversationHost, id: string) {
  const mine = (tools: object | undefined) => {
    const names = Object.keys(tools ?? {}).filter((name) =>
      name.startsWith(toolStart(id)),
    );
    return names.length === 0
      ? undefined
      : { tools: Object.fromEntries(names.map((name) => [name, null])) };
  };
  const everywhere = mine(host.tools.toolCatalog().defaults);
  if (everywhere !== undefined) await host.tools.setDefaultTools(everywhere);
  for (const project of host.workspace().projects) {
    const there = mine(project.tools);
    if (there !== undefined)
      await host.tools.setProjectTools(project.id, there);
  }
}

/** The project meant by its id or name; undefined for everywhere. */
export function offerPlace(host: ConversationHost, to: string) {
  if (to === "everywhere") return undefined;
  const project = host
    .workspace()
    .projects.find((item) => item.id === to || item.name === to);
  if (project === undefined)
    throw new RequestError(404, `There is no project ${to}.`);
  return project;
}

/** Switches its tools on or off everywhere, or in one project named by its id or name. */
export async function offer(
  host: ConversationHost,
  id: string,
  to: string,
  on: boolean,
): Promise<void> {
  const names = toolsOf(host, id);
  if (names.length === 0)
    throw new RequestError(409, "It has no tools, or is not running.");
  const tools = Object.fromEntries(names.map((name) => [name, on || null]));
  const project = offerPlace(host, to);
  if (project === undefined) await host.tools.setDefaultTools({ tools });
  else await host.tools.setProjectTools(project.id, { tools });
}
