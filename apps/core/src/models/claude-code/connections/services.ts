// What an agent's file says about the services Claude Code itself is connected to, whose tools are called
// `mcp__<service>__<tool>` there. The file names a tool, or a service for all of its tools.

/** Without `only` it may use all that are on. */
export type Services = { only?: readonly string[]; never: readonly string[] };

export const ALL_SERVICES: Services = { never: [] };
export const NO_SERVICES: Services = { only: [], never: [] };

const SERVICE_TOOL = /^mcp__(?!ws__)/;

/** `has`: whether a name is a tool of Workstation's, as those of its own MCP servers are. */
export function servicesOf(
  def: {
    tools?: readonly string[] | undefined;
    disallowedTools?: readonly string[] | undefined;
  },
  has: (tool: string) => boolean,
): Services {
  const theirs = (names: readonly string[]) =>
    names
      .map((name) => name.trim())
      .filter((name) => SERVICE_TOOL.test(name) && !has(name));
  return {
    ...(def.tools === undefined ? {} : { only: theirs(def.tools) }),
    never: theirs(def.disallowedTools ?? []),
  };
}

/** A service's tools as a person reads them: "Gmail (search_threads)", and "Gmail (all of it)" for a whole service. */
export function namedPlainly(name: string): string {
  const [service = "", ...tool] = name.replace(SERVICE_TOOL, "").split("__");
  const plain = service.replace(/^claude_ai_/, "").replaceAll("_", " ");
  return `${plain} (${tool.join("__") || "all of it"})`;
}

const covers = (names: readonly string[], tool: string) =>
  names.some((name) => tool === name || tool.startsWith(`${name}__`));

/** What both leave: a helper gets no more than the agent that starts it, and no more than its own file says. */
export function bothLeave(a: Services, b: Services): Services {
  const only =
    a.only === undefined || b.only === undefined
      ? (a.only ?? b.only)
      : [
          ...a.only.filter((name) => covers(b.only ?? [], name)),
          ...b.only.filter((name) => covers(a.only ?? [], name)),
        ];
  return {
    ...(only === undefined ? {} : { only: [...new Set(only)] }),
    never: [...new Set([...a.never, ...b.never])],
  };
}

/** Whether a step may run; one that is no service's always may, as far as this goes. */
export const mayUse = ({ only, never }: Services, tool: string): boolean =>
  !SERVICE_TOOL.test(tool) ||
  ((only === undefined || covers(only, tool)) && !covers(never, tool));

/** Whether an agent may use anything of a service, named as its tools begin. */
export const reaches = ({ only, never }: Services, service: string): boolean =>
  !never.includes(service) &&
  (only === undefined ||
    only.some((name) => name === service || name.startsWith(`${service}__`)));
