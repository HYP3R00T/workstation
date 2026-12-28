// Skills and agents by where they lie, so a section says where a thing is from and what else reads it: Claude Code's folder,
// the plugins, the owner's Workstation folder, the shared ~/.agents, then any other folder.

export type PlaceId = "claude" | "plugins" | "workstation" | "shared";
export type Placed<T> = {
  id: string;
  title: string;
  info?: string;
  /** The folder it is, for all but plugins. */
  path?: string;
  items: T[];
};

type Found = { plugin?: string | undefined; scope: string };
type Root = { path: string; label: string };

/** What Core calls the folders of each place (agent/skills/scan.ts and agent/agents/scan.ts). */
const PLACE_OF: Readonly<Record<string, PlaceId>> = {
  "Claude Code": "claude",
  "Claude synced": "claude",
  Workstation: "workstation",
  "Built in": "workstation",
  Agents: "shared",
  "Your .agents": "shared",
};

/**
 * The things by place, in the order of `places`; other folders follow under their own name. A place without any is left
 * out unless it is one of `always`.
 */
export function byPlace<T extends Found>(
  items: readonly T[],
  rootOf: (item: T) => Root | undefined,
  places: readonly (Omit<Placed<T>, "items" | "id"> & { id: PlaceId })[],
  always: readonly PlaceId[] = [],
): Placed<T>[] {
  const found = new Map<string, Placed<T>>(
    places.map((place) => [place.id, { ...place, items: [] }]),
  );
  for (const item of items) {
    const root = rootOf(item);
    const id =
      item.plugin !== undefined
        ? "plugins"
        : item.scope === "studio"
          ? "workstation"
          : (PLACE_OF[root?.label ?? ""] ?? `folder:${root?.path ?? ""}`);
    const place = found.get(id) ?? {
      id,
      title: root?.label ?? "Other",
      ...(root === undefined ? {} : { path: root.path }),
      items: [],
    };
    place.items.push(item);
    found.set(id, place);
  }
  return [...found.values()].filter(
    ({ id, items }) => items.length > 0 || always.includes(id as PlaceId),
  );
}

/** What plugins brought, by plugin and by name. */
export function byPlugin<T extends { plugin?: string | undefined }>(
  items: readonly T[],
): { id: string; label: string; items: T[] }[] {
  const found = new Map<string, T[]>();
  for (const item of items) {
    if (item.plugin === undefined) continue;
    found.set(item.plugin, [...(found.get(item.plugin) ?? []), item]);
  }
  return [...found]
    .map(([id, own]) => ({ id, label: id.split("@")[0] ?? id, items: own }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
