// Whose tools and MCP servers there are to look for: the owner's, those of each studio that is on, and a project's own.
import {
  ownerPlaces,
  type PlaceKind,
  projectPlaces,
} from "../../../base/shared/places.ts";
import type { StudioRoots } from "../../../base/shared/studio-roots.ts";

export type ToolProject = { id: string; name: string; folders: string[] };

export type Scope = {
  /** The first part of the key of what is found: `own`, `studio:<id>` or `project:<id>`. */
  from: string;
  /** Whose they are; the owner's have no name. */
  name?: string;
  /** Only in this project. */
  projectId?: string;
  folders: string[];
};

type Look = {
  owner: string;
  userHome: string;
  studios?: StudioRoots | undefined;
};

export async function scopes(
  kind: Extract<PlaceKind, "tools" | "mcp">,
  { owner, userHome, studios }: Look,
  projects: readonly ToolProject[],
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
