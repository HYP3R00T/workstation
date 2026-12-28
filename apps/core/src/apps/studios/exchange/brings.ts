// What a studio brings beside its code: folders of skills, agents, hooks, tools and MCP servers, schedules, and servers of models. Each goes
// where Workstation's own of its kind live, with the studio's name on it, and goes when the studio is switched off.
import { join } from "node:path";
import {
  type StudioPart,
  WIDGET_SIZE,
  type WidgetInfo,
} from "@workstation/protocol";
import type { StudioManifest } from "@workstation/studio-api";
import {
  followStudios,
  type Scheduler,
  type StudioScheduleWish,
} from "../../../agent/builtins/kernel.ts";
import type { Logger } from "../../../base/logging/logger.ts";
import { given } from "../../../base/shared/given.ts";
import type { StudioRoots } from "../../../base/shared/studio-roots.ts";
import type { ProviderHost } from "../../../models/providers/host.ts";
import { StudioConfig } from "../config.ts";
import { findStudios } from "../folders/find.ts";
import { apiMisfit } from "../manifest.ts";

type On = { manifest: StudioManifest; folder: string };

export type Bringing = {
  roots: StudioRoots;
  scheduler: Scheduler;
  providers: ProviderHost;
};

/** Whether it is a place to open. */
export const hasScreens = ({ web, screens }: StudioManifest): boolean =>
  web !== undefined && screens !== false;

/** What a studio brings, by kind. */
export const partsOf = (manifest: StudioManifest): StudioPart[] =>
  (
    [
      ["screens", hasScreens(manifest) ? manifest.web : undefined],
      ["widgets", manifest.widgets?.length],
      ["skills", manifest.skills],
      ["agents", manifest.agents],
      ["hooks", manifest.hooks],
      ["tools", manifest.tools],
      ["mcp", manifest.mcp],
      ["commands", manifest.commands?.length],
      ["schedules", manifest.schedules?.length],
      ["providers", manifest.providers?.length],
    ] as const
  ).flatMap(([part, there]) =>
    there === undefined || there === 0 ? [] : [part],
  );

/** Its widgets, as every page that shows widgets knows them. */
export const widgetsOf = (
  { id, name, widgets }: StudioManifest,
  page: number,
): WidgetInfo[] | undefined =>
  widgets?.map(({ file, ...widget }) => ({
    size: WIDGET_SIZE,
    ...widget,
    id: `${id}/${widget.id}`,
    studio: name,
    ...(file === undefined ? {} : { page }),
  }));

function rootsFrom(on: readonly On[]): StudioRoots["list"] {
  return on.map(({ manifest, folder }) => {
    const { id, name, skills, agents, hooks, tools, mcp } = manifest;
    const at = (path: string | undefined) =>
      path === undefined ? undefined : join(folder, path);
    return {
      id,
      name,
      folder,
      ...given({
        skills: at(skills),
        agents: at(agents),
        hooks: at(hooks),
        tools: at(tools),
        mcp: at(mcp),
      }),
    };
  });
}

/** The folders of the studios that are on, before the studios start: a turn that goes on at once has its hooks. */
export async function firstRoots(
  parents: readonly string[],
  configPath: string,
  log: Logger,
): Promise<StudioRoots> {
  const config = await StudioConfig.open(configPath, log);
  const { found } = await findStudios(
    [...parents, ...config.folders],
    config.removed,
  );
  return {
    list: rootsFrom(
      found.flatMap(({ manifest, folder }) =>
        manifest !== undefined &&
        config.isOn(manifest.id) &&
        apiMisfit(manifest) === undefined
          ? [{ manifest, folder }]
          : [],
      ),
    ),
  };
}

/** Puts what the studios that are on bring in its places, and takes away what the others brought. */
export async function bring(
  { roots, scheduler, providers }: Bringing,
  on: readonly On[],
  /** Where a studio's new conversations go: a section of its project, if it has one. */
  sectionOf: (id: string) => string | undefined,
  problem: (studio: string, what: string, error: unknown) => void,
): Promise<void> {
  roots.list = rootsFrom(on);
  await followStudios(
    scheduler,
    on.flatMap(({ manifest: { id, name, schedules = [] } }) =>
      schedules.map(
        ({ id: key, title, prompt, when }): StudioScheduleWish => ({
          studio: { id, name },
          key,
          input: {
            title,
            prompt,
            when,
            where: { kind: "fresh", ...given({ sectionId: sectionOf(id) }) },
          },
        }),
      ),
    ),
    (id, key, error) => problem(id, `Schedule ${key}`, error),
  );
  const wishes = on.flatMap(({ manifest: { id, name, providers = [] } }) =>
    providers.map((provider) => ({
      studio: id,
      wish: {
        id: `${id}-${provider.id}`,
        name: provider.name,
        address: provider.address.replace(/\/+$/, ""),
        models: provider.models,
        key: provider.key === true,
        studio: name,
      },
    })),
  );
  await providers.followStudios(
    wishes.map(({ wish }) => wish),
    (wish, error) =>
      problem(
        wishes.find((item) => item.wish === wish)?.studio ?? "",
        `Models of ${wish.name}`,
        error,
      ),
  );
}
