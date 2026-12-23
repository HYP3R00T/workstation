// The folders of skills, agents, hooks, tools and MCP servers the studios that are on bring. The studio loader fills this in; the skill,
// agent, hook and tool services read it at each look, and know nothing else of studios.

export type StudioRoot = {
  /** The studio. */
  id: string;
  name: string;
  folder: string;
  skills?: string;
  agents?: string;
  hooks?: string;
  tools?: string;
  mcp?: string;
};

/** Read at every use: `list` is replaced when a studio is switched or changes. */
export type StudioRoots = { list: readonly StudioRoot[] };

/** One kind's folders, with the name of the studio each is from. */
export const rootsOf = (
  roots: StudioRoots | undefined,
  kind: "skills" | "agents",
): { path: string; label: string }[] =>
  (roots?.list ?? []).flatMap(({ name, [kind]: path }) =>
    path === undefined ? [] : [{ path, label: name }],
  );
