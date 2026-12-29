// What a studio asks for in its studio.json, as it comes out on this computer: said in a few words for the person's yes,
// and made into the sandbox its process is held to. One that asks for nothing gets its own code to read and its own
// data to change. See docs/develop/safety.md.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { StudioAsks } from "@workstation/protocol";
import type { StudioManifest, StudioUse } from "@workstation/studio-api";
import { sha256 } from "../../../base/shared/fingerprint.ts";
import { systemProgram } from "../../../base/shared/system-programs.ts";
import type { Yeses } from "../../../base/storage/yeses.ts";
import { findOnPath } from "../../../computer/machine/commands.ts";
import { fenceState } from "../../../safety/fence/fence.ts";
import { realSync, within } from "../../../safety/fence/guard.ts";
import type { Sandbox } from "../../../safety/fence/sandbox.ts";
import type { SettingValue, StudioSettings } from "../settings.ts";

export type Asks = {
  folders: { path: string; write: boolean; why?: string | undefined }[];
  /** The folders of its project, which the person adds to. */
  project?: { write: boolean; why?: string | undefined };
  /** `true` is any site. */
  network: true | readonly string[];
  programs: readonly string[];
  /** It starts conversations in its project, whose agents are held to none of this. */
  agents: boolean;
  /** What it uses of other studios. */
  uses?: readonly StudioUse[] | undefined;
  /** It plays sound. */
  sound?: true;
  /** It records, from a microphone or what plays. */
  microphone?: true;
};

/** What it asks for now: a folder may be the value of one of its settings. */
export function asksOf(
  manifest: StudioManifest,
  settings: Record<string, SettingValue>,
): Asks {
  const asks: Asks = {
    folders: [],
    network: manifest.network ?? [],
    programs: manifest.programs ?? [],
    agents: manifest.asksAgents === true,
    uses: manifest.uses,
    // Left out when not asked for, so that a yes given before stays one.
    ...(manifest.sound === true ? { sound: true as const } : {}),
    ...(manifest.microphone === true ? { microphone: true as const } : {}),
  };
  for (const item of manifest.folders ?? []) {
    const { write = false, why } = item;
    if ("project" in item) {
      asks.project = { write, why };
      continue;
    }
    const named = "setting" in item ? settings[item.setting] : item.path;
    if (typeof named !== "string" || named.trim() === "") continue;
    const path = named.trim().replace(/^~(?=\/|$)/, homedir());
    if (path.startsWith("/")) asks.folders.push({ path, write, why });
  }
  return asks;
}

/** The same for the person to see, with whether they agreed; undefined when it asks for nothing. */
export function askedBy(
  manifest: StudioManifest,
  {
    settings,
    yeses,
  }: { settings: Pick<StudioSettings, "values">; yeses: Yeses },
): StudioAsks | undefined {
  const asks = asksOf(manifest, settings.values(manifest));
  const words = wordsOf(asks);
  if (words.length === 0) return undefined;
  const mark = markOf(asks);
  return {
    words: fenceState().on
      ? words
      : [...words, "Use all your files: this computer has no sandbox"],
    mark,
    agreed: yeses.state(`studio:${manifest.id}`, mark) === "on",
  };
}

const short = (path: string) =>
  within(path, homedir()) ? `~${path.slice(homedir().length)}` : path;

/** Each thing it asks for, in a few words. Empty when it asks for nothing. */
export function wordsOf(asks: Asks): string[] {
  const why = (text: string | undefined) =>
    text === undefined ? "" : ` (${text})`;
  const verb = (write: boolean) => (write ? "Change" : "Read");
  return [
    ...asks.folders.map(
      (item) => `${verb(item.write)} ${short(item.path)}${why(item.why)}`,
    ),
    ...(asks.project === undefined
      ? []
      : [
          `${verb(asks.project.write)} the folders added to its project${why(asks.project.why)}`,
        ]),
    ...(asks.network === true
      ? ["Reach any site"]
      : asks.network.length === 0
        ? []
        : [`Reach ${asks.network.join(", ")}`]),
    ...(asks.programs.length === 0
      ? []
      : [`Use ${asks.programs.join(", ")}, with what they keep`]),
    ...(asks.uses ?? []).map(
      ({ studio, offer, change = false, why: reason }) =>
        `${change ? "Use and change" : "Use"} ${offer} of the studio ${studio}${why(reason)}`,
    ),
    ...(asks.sound === true ? ["Play sound"] : []),
    ...(asks.microphone === true
      ? ["Record sound: the microphone, and what plays here"]
      : []),
    ...(asks.agents ? ["Give work to your agents, who may do more"] : []),
  ];
}

/** What a yes is to: changed words for the same thing need no new one. */
export const markOf = ({ folders, project, uses, ...others }: Asks): string =>
  sha256(
    JSON.stringify({
      folders: folders.map(({ path, write }) => [realSync(path), write]).sort(),
      project: project?.write,
      ...others,
      // Left out when there are none, so that a yes given before stays one.
      uses: uses
        ?.map(({ studio, offer, change = false }) => [studio, offer, change])
        .sort(),
    }),
  );

/** Workstation's own code, which a studio runs on. */
export const CODE = [
  "node_modules",
  "packages",
  "apps/core",
  "core",
  "bin",
].map((name) =>
  fileURLToPath(new URL(`../../../../../../${name}`, import.meta.url)),
);

/** Where programs lie in the owner's home. */
const programPlaces = (): string[] =>
  [
    dirname(dirname(process.execPath)),
    ...(process.env.PATH ?? "").split(delimiter),
    join(homedir(), ".local/share/mise"),
  ].filter((at) => within(at, homedir()) && at !== homedir());

/** What a program keeps under its own name, such as its sign-in, and the program itself. */
async function keptBy(program: string): Promise<string[]> {
  const found = await findOnPath(program);
  return [
    `.${program}`,
    `.${program}config`,
    `.config/${program}`,
    `.local/share/${program}`,
  ]
    .map((name) => join(homedir(), name))
    .concat(found === undefined ? [] : [dirname(realSync(found))]);
}

/** The sandbox its process is held to. `scratch` is its own folder among Core's. */
export async function sandboxFor(
  asks: Asks,
  studio: {
    folder: string;
    dataFolder: string;
    scratch: string;
    projectFolders: readonly string[];
  },
): Promise<Sandbox> {
  const wanted = [
    ...asks.folders,
    ...(asks.project === undefined
      ? []
      : studio.projectFolders
          .filter((path) => path !== studio.folder)
          .map((path) => ({ path, write: asks.project?.write === true }))),
  ];
  const kept = await Promise.all(asks.programs.map(keptBy));
  return {
    alone: true,
    scratch: studio.scratch,
    write: [
      studio.dataFolder,
      ...wanted.filter((item) => item.write).map((item) => item.path),
    ],
    read: [
      ...CODE,
      ...programPlaces(),
      ...kept.flat(),
      buildsOf(studio.scratch),
      studio.folder,
      ...wanted.filter((item) => !item.write).map((item) => item.path),
    ].filter(existsSync),
    sites: asks.network === true ? undefined : asks.network,
    ...(asks.microphone === true
      ? { sound: "record" as const }
      : asks.sound === true
        ? { sound: "play" as const }
        : {}),
  };
}

/** Where Core puts its builds: not among the studio's own files, which could lead Core elsewhere with a link. */
export const buildsOf = (scratch: string): string => join(scratch, "build");

const run = promisify(execFile);

const PASSED =
  /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TZ|TERM|COLORTERM|NODE_ENV|XDG_\w+)$/;

/** Core's environment holds more than a studio is to know. `gh` keeps its sign-in in the keyring, which stays shut. Only the system's own `gh` is asked for it. */
export async function environmentFor({
  programs,
}: Asks): Promise<Record<string, string>> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env))
    if (value !== undefined && PASSED.test(name)) env[name] = value;
  const gh = programs.includes("gh") ? systemProgram("gh") : undefined;
  if (gh !== undefined) {
    const token = await run(gh, ["auth", "token"], {
      timeout: 10_000,
    }).then(
      ({ stdout }) => stdout,
      () => "",
    );
    if (token.trim() !== "") env.GH_TOKEN = token.trim();
  }
  return env;
}
