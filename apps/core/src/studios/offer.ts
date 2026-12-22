// Where a studio's tools are offered: always in its own project, and in the projects, or everywhere, the owner or an
// agent switched them on. These are the same switches as every tool's.
import type { ToolGroup } from "@workstation/protocol";
import type { ConversationHost } from "../conversation/host.ts";
import { RequestError } from "../shared/errors.ts";
import { groupId } from "./tool-group.ts";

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
  if (to === "everywhere") {
    await host.tools.setDefaultTools({ tools });
    return;
  }
  const project = host
    .workspace()
    .projects.find((item) => item.id === to || item.name === to);
  if (project === undefined)
    throw new RequestError(404, `There is no project ${to}.`);
  await host.tools.setProjectTools(project.id, { tools });
}
