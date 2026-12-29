// Whose tools and MCP servers there are to look for: the owner's, those of each studio that is on, a project's own and
// those an agent has for itself.
import { join } from "node:path";
import { given } from "../../../base/shared/given.ts";
import {
  ownerPlaces,
  type PlaceKind,
  projectPlaces,
} from "../../../base/shared/places.ts";
import type { StudioRoots } from "../../../base/shared/studio-roots.ts";

export type ToolProject = { id: string; name: string; folders: string[] };

/** An agent with a folder of its own. */
export type ToolAgent = { name: string; folder: string };

export type Scope = {
  /** The first part of the key of what is found: `own`, `studio:<id>`, `project:<id>` or `agent:<name>`. */
  from: string;
  /** Whose they are; the owner's have no name. */
  name?: string;
  /** Only in this project. */
  projectId?: string;
  /** Only for this agent. */
  agent?: string;
  folders: string[];
};

/** What a group of tools found there says of who gets it. */
export const onlyFor = ({
  projectId,
  agent,
}: {
  projectId?: string | undefined;
  agent?: string | undefined;
}) =>
  projectId === undefined && agent === undefined
    ? {}
    : { ...given({ projectId, agent }), only: true };

type Look = {
  owner: string;
  userHome: string;
  studios?: StudioRoots | undefined;
};

export async function scopes(
  kind: Extract<PlaceKind, "tools" | "mcp">,
  { owner, userHome, studios }: Look,
  projects: readonly ToolProject[],
  agents: readonly ToolAgent[] = [],
): Promise<Scope[]> {
  const brought = (studios?.list ?? []).flatMap(({ id, name, [kind]: path }) =>
    path === undefined ? [] : [{ id, name, path }],
  );
  // What a studio that is on brings to every project is not its own project's a second time.
  const known = new Set(brought.map(({ path }) => path));
  return [
    {
      from: "own",
      folders: ownerPlaces(kind, owner, userHome).map(({ path }) => path),
    },
    ...brought.map(({ id, name, path }) => ({
      from: `studio:${id}`,
      name,
      folders: [path],
    })),
    ...agents.map(({ name, folder }) => ({
      from: `agent:${name}`,
      name,
      agent: name,
      folders: [join(folder, kind)],
    })),
    ...(await Promise.all(
      projects.map(async ({ id, name, folders }) => ({
        from: `project:${id}`,
        name,
        projectId: id,
        folders: (
          await Promise.all(
            folders.map((folder) => projectPlaces(kind, folder, userHome)),
          )
        )
          .flat()
          .map(({ path }) => path)
          .filter((path) => !known.has(path)),
      })),
    )),
  ];
}
