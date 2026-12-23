// Finding studios: a folder with a studio.json, in each folder Core looks in or one level down.

import { readdir } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AbilityCard,
  OwnModel,
  ScheduleWhen,
  Site,
  WidgetSize,
} from "@workstation/protocol";
import { STUDIO_API, type StudioManifest } from "@workstation/studio-api";
import { z } from "zod";
import { readOpen } from "../fence/guard.ts";
import { findOnPath } from "../machine/commands.ts";
import { messageOf } from "../shared/errors.ts";

const Id = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,39}$/, "lower-case letters, digits and dashes");

/** A folder inside the studio's own. */
const Inside = z
  .string()
  .refine(
    (path) => !isAbsolute(path) && !path.split(/[\\/]/).includes(".."),
    "a folder inside the studio's",
  );

/** Each `id` or `key` once. */
const once = <T extends z.ZodType>(item: T, most: number) =>
  z
    .array(item)
    .max(most)
    .refine((list) => {
      const names = list.map((entry) => {
        const { id, key } = entry as { id?: string; key?: string };
        return id ?? key;
      });
      return new Set(names).size === names.length;
    }, "each with an id or key of its own");

const settingBase = {
  key: z
    .string()
    .regex(/^[a-z][A-Za-z0-9]{0,39}$/, "letters and digits, such as apiKey"),
  label: z.string().min(1).max(60),
  info: z.string().max(300).optional(),
};

const Setting = z.discriminatedUnion("type", [
  z.object({
    ...settingBase,
    type: z.literal("text"),
    default: z.string().optional(),
  }),
  z.object({
    ...settingBase,
    type: z.literal("number"),
    default: z.number().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
  }),
  z.object({
    ...settingBase,
    type: z.literal("switch"),
    default: z.boolean().optional(),
  }),
  z.object({
    ...settingBase,
    type: z.literal("choice"),
    options: z
      .array(z.object({ value: z.string(), label: z.string() }))
      .min(1)
      .max(50),
    default: z.string(),
  }),
  z.object({ ...settingBase, type: z.literal("secret") }),
]);

const Widget = z.object({
  id: Id,
  title: z.string().min(1).max(60),
  icon: z
    .string()
    .regex(/^[a-z0-9-]{1,60}$/, "the name of a Lucide icon")
    .optional(),
  size: WidgetSize.optional(),
});

const Command = z
  .object({
    id: Id,
    title: z.string().min(1).max(80),
    keywords: z.string().max(200).optional(),
    screen: z.string().optional(),
    prompt: z.string().min(1).max(20_000).optional(),
  })
  .refine(
    ({ screen, prompt }) => (screen === undefined) !== (prompt === undefined),
    "a screen to open or a prompt to send, one of them",
  );

const Schedule = z.object({
  id: Id,
  title: z.string().min(1).max(120),
  prompt: z.string().min(1).max(100_000),
  when: ScheduleWhen.refine(
    ({ kind }) => kind === "every" || kind === "cron" || kind === "file",
    "every, cron or file",
  ),
});

const Provider = z.object({
  id: Id,
  name: z.string().min(1).max(60),
  address: z.url({ protocol: /^https?$/, error: "an http or https address" }),
  key: z.boolean().optional(),
  models: z
    .array(OwnModel.omit({ byHand: true, set: true }))
    .min(1)
    .max(200),
});

const folderBase = {
  write: z.boolean().optional(),
  why: z.string().max(80).optional(),
};
const Folder = z.union([
  z.strictObject({
    path: z.string().regex(/^(~?\/|~$)/, "a full path, or one from ~"),
    ...folderBase,
  }),
  z.strictObject({ setting: z.string(), ...folderBase }),
  z.strictObject({ project: z.literal(true), ...folderBase }),
]);

const OfferName = z
  .string()
  .regex(/^[a-z][A-Za-z0-9-]{0,39}$/, "letters, digits and dashes");
const Offer = z.object({
  name: OfferName,
  description: z.string().min(1).max(500),
  change: z.boolean().optional(),
});
const Use = z.strictObject({
  studio: Id,
  offer: OfferName,
  change: z.boolean().optional(),
  why: z.string().max(80).optional(),
});

const Manifest = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  description: z.string().max(400).optional(),
  card: AbilityCard.optional(),
  version: z.string().max(40).optional(),
  api: z
    .number({
      error: `give the studio API it is written for, now ${STUDIO_API}`,
    })
    .int()
    .positive(),
  core: z.string().optional(),
  web: z.string().optional(),
  programs: z
    .array(z.string().regex(/^[\w.+-]+$/, "a program's name, without a path"))
    .max(30)
    .optional(),
  folders: z.array(Folder).max(20).optional(),
  network: z.union([z.literal(true), z.array(Site).max(50)]).optional(),
  offers: z.array(Offer).max(40).optional(),
  uses: z.array(Use).max(40).optional(),
  asksAgents: z.boolean().optional(),
  sound: z.boolean().optional(),
  microphone: z.boolean().optional(),
  screens: z.boolean().optional(),
  widgets: once(Widget, 40).optional(),
  skills: Inside.optional(),
  agents: Inside.optional(),
  hooks: Inside.optional(),
  tools: Inside.optional(),
  mcp: Inside.optional(),
  settings: once(Setting, 40).optional(),
  commands: once(Command, 40).optional(),
  schedules: once(Schedule, 20).optional(),
  providers: once(Provider, 10).optional(),
});

/** A studio folder: its studio.json and which of its programs are not installed, or why that cannot be read. */
export type FoundStudio = { folder: string } & (
  | { manifest: StudioManifest; missing: string[]; error?: never }
  | { error: string; manifest?: never; missing?: never }
);

/** The studio in `folder`, or undefined when it has no studio.json. */
export async function readStudio(
  folder: string,
): Promise<FoundStudio | undefined> {
  let text: string;
  try {
    text = await readOpen(join(folder, "studio.json"));
  } catch {
    return undefined;
  }
  try {
    const parsed = Manifest.parse(JSON.parse(text));
    const manifest = Object.fromEntries(
      Object.entries(parsed).filter(([, item]) => item !== undefined),
    ) as StudioManifest;
    return { folder, manifest, missing: await missingOf(manifest) };
  } catch (error) {
    const why =
      error instanceof z.ZodError
        ? error.issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
            .join("; ")
        : messageOf(error);
    return { folder, error: `Its studio.json cannot be read: ${why}` };
  }
}

async function missingOf({ programs = [] }: StudioManifest): Promise<string[]> {
  const found = await Promise.all(programs.map((name) => findOnPath(name)));
  return programs.filter((_name, index) => found[index] === undefined);
}

/** Why this Workstation cannot run the studio, when it is written for another version of the studio API. */
export function apiMisfit({ api }: StudioManifest): string | undefined {
  if (api === STUDIO_API) return undefined;
  return api > STUDIO_API
    ? `It needs studio API ${api}, and this Workstation has ${STUDIO_API}. Update Workstation.`
    : `It is written for studio API ${api}, and this Workstation has ${STUDIO_API}. Update the studio.`;
}

/** The studios that come with Workstation, beside its own code. */
export const SHIPPED_STUDIOS = fileURLToPath(
  new URL("../../../../studios", import.meta.url),
);

/** Every studio in `parents` and `shipped`: each may be a studio itself, or hold studio folders. The first of an ID wins. */
export async function findStudios(
  parents: readonly string[],
  shipped?: string,
): Promise<FoundStudio[]> {
  const found = new Map<string, FoundStudio>();
  for (const parent of [
    ...parents,
    ...(shipped === undefined ? [] : [shipped]),
  ]) {
    const names = await readdir(parent).catch(() => []);
    for (const folder of [
      parent,
      ...names.sort().map((name) => join(parent, name)),
    ]) {
      const studio = await readStudio(folder);
      if (studio === undefined) continue;
      const key = studio.manifest?.id ?? studio.folder;
      if (!found.has(key)) found.set(key, studio);
    }
  }
  return [...found.values()];
}
