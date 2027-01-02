// Where Core keeps its files. Two folders, split by whether a file goes with the owner or stays with this computer:
//
//   The machine folder, `~/.workstation` (or `WORKSTATION_HOME`), Core's own data in `core/`: sign-ins, the owner
//   token, browser sessions, this install's ID, the secrets key, settings that only make sense here, the search index,
//   logs and usage counts. Fixed in place; losing it costs sign-ins, never the owner's work.
//
//   The owner's folder (`resolveDataFolder`, `~/Workstation` unless moved): the coordinator's files, projects, conversations'
//   outputs, studios, settings, setup notes and the conversation store. Any name, anywhere, theirs to track with git or back up.
//   See docs/develop/data-and-settings.md.
//
// Everything is owner-only: folders 0700, files 0600.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
} from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { type Logger, silentLogger } from "../logging/logger.ts";
import { asObject, asRecord, readOrSetAside, readOrStop } from "./json-file.ts";

export type Home = {
  /** `~/.workstation` */
  readonly root: string;
  /** `~/.workstation/core` */
  readonly core: string;
  /** The discovery file other programs read to find a running Core. */
  readonly discovery: string;
  /** The same, out of agents' reach, for programs that then send the owner token there or act on the process. */
  readonly running: string;
  /** Held locked while a Core runs. */
  readonly lock: string;
  /** The owner token. */
  readonly token: string;
  /** Hashes of the signed-in browser sessions. */
  readonly sessions: string;
  /** Model-provider credentials (API keys and sign-in tokens). Never shown, never logged. */
  readonly credentials: string;
  /** Secrets agents use by name, encrypted; and their key. Never shown, never logged. */
  readonly secrets: string;
  readonly secretsKey: string;
  /** The stable ID of this install, which some provider sign-ins ask for. */
  readonly deviceId: string;
  /** Providers the owner added: own addresses, more accounts and newly listed models. No keys. */
  readonly ownProviders: string;
  /** The engines for sound, with their keys. */
  readonly media: string;
  /** A random ID for this install that the owner's folder may record; never sent anywhere. */
  readonly computerId: string;
  /** Settings that belong to this computer alone (`local` ones), where the owner's folder is among them. */
  readonly localPreferences: string;
  /** What single projects and studios may use of this computer (safety/fence/shares.ts). No agent writes it. */
  readonly limits: string;
  /** The conversation search index, rebuilt from the conversations when missing. */
  readonly search: string;
  /** What Core keeps of each conversation's Claude Code session. */
  readonly claudeCode: string;
  /** The configuration folders of the Claude accounts the owner added, one each. Not in `core/`: Claude Code's own. */
  readonly claudeAccounts: string;
  /** The table for search by meaning, once the owner got it. */
  readonly meaning: string;
  /** The model for speech to text, once the owner got it. */
  readonly speech: string;
  /** What each project's and each studio's sandbox keeps, one folder each. */
  readonly sandboxes: string;
  /** Save points of the studios' code. Not in `core/`: git works on them inside the fence. */
  readonly studioSaves: string;
  /** The installed app, which the owner's Core runs from (base/storage/app.ts), and its command. No agent can change them. */
  readonly app: string;
  readonly command: string;
  /** The desktop app among the computer's own applications. No agent can change it: the owner starts what it names. */
  readonly launcher: string;
  /** What the desktop app keeps, its sign-in among it: out of agents' reach. */
  readonly desktop: string;
  /** Files Core writes and then uses itself, for a moment: agents can read them only. */
  readonly staging: string;
  /** Core's log files. */
  readonly logs: string;
  /** Installed and personal studios' code, one folder each. */
  readonly studios: string;
  /** Tokens and cost per day, counted from the running total. */
  readonly usageDays: string;
  /** What each subscription has used, and which are at their limit. */
  readonly subscriptions: string;
  /** What paid keys have cost, and the yeses to go on past a limit. */
  readonly spending: string;
  /** Other computers of the owner's, where heavy work can run. */
  readonly computers: string;
  /** How far agents got in the conversations of other programs. */
  readonly otherPrograms: string;
  /** What happened, for the Activity page. */
  readonly activity: string;
  /** Which hooks the owner said yes to on this computer, and what hooks did last. */
  readonly hooks: string;
  /** Which widgets' commands the owner allowed, on this computer. */
  readonly widgets: string;
  /** Which tools from files the owner agreed to, on this computer. */
  readonly yeses: string;
  /** What ran, and what the owner agreed to. */
  readonly record: string;
  /** How the instructions, notes and settings were before: a git repository of Core's own. */
  readonly history: string;
  /** What each MCP server offered when they agreed to it, and their sign-ins. */
  readonly servers: string;
  readonly serverSignIns: string;
  /** What background commands printed, for a week. */
  readonly commands: string;
};

const defaultMachineHome = (userHome: string) => join(userHome, ".workstation");

/** Whether it is the owner's usual one. */
export const isUsual = (home: Pick<Home, "root">): boolean =>
  resolve(home.root) === defaultMachineHome(homedir());

export function resolveHome(
  root = process.env.WORKSTATION_HOME ?? defaultMachineHome(homedir()),
): Home {
  const core = join(root, "core");
  return {
    root,
    core,
    discovery: join(root, "core.json"),
    running: join(root, "core", "running.json"),
    lock: join(core, "core.lock"),
    token: join(core, "token"),
    sessions: join(core, "sessions.json"),
    credentials: join(core, "credentials.json"),
    secrets: join(core, "secrets.json"),
    secretsKey: join(core, "secrets.key"),
    deviceId: join(core, "device-id"),
    ownProviders: join(core, "providers.json"),
    media: join(core, "media.json"),
    computers: join(core, "computers.json"),
    otherPrograms: join(core, "other-programs.json"),
    computerId: join(core, "computer-id"),
    localPreferences: join(core, "preferences.json"),
    limits: join(core, "limits.json"),
    claudeCode: join(core, "claude-code"),
    claudeAccounts: join(root, "claude-accounts"),
    search: join(core, "search.sqlite"),
    meaning: join(root, "models", "meaning"),
    speech: join(root, "models", "speech"),
    sandboxes: join(root, "sandbox"),
    studioSaves: join(root, "studio-saves"),
    app: join(root, "app"),
    command: isUsual({ root })
      ? join(homedir(), ".local", "bin", "workstation")
      : join(root, "app", "workstation"),
    launcher: isUsual({ root })
      ? join(homedir(), ".local/share/applications/workstation.desktop")
      : join(root, "app", "workstation.desktop"),
    desktop: join(core, "desktop"),
    staging: join(root, "staging"),
    logs: join(root, "logs"),
    studios: join(root, "studios"),
    usageDays: join(core, "usage-days.json"),
    subscriptions: join(core, "subscriptions.json"),
    spending: join(core, "spending.json"),
    activity: join(core, "activity.json"),
    hooks: join(core, "hooks.json"),
    widgets: join(core, "widgets.json"),
    yeses: join(core, "yeses.json"),
    record: join(core, "record.sqlite"),
    history: join(core, "history"),
    servers: join(core, "servers.json"),
    serverSignIns: join(core, "server-sign-ins.json"),
    commands: join(core, "commands"),
  };
}

/** The owner's folder: everything of theirs, laid out the same wherever it lives. */
export type DataFolder = {
  readonly root: string;
  /** `workstation.json`: marks the folder as Workstation's and records its layout version. */
  readonly marker: string;
  /** `settings/`: the owner's preferences, schedules and studios. */
  readonly settings: string;
  readonly preferences: string;
  readonly schedules: string;
  /** Where the widgets sit on Home and the projects' pages. */
  readonly surfaces: string;
  readonly studioConfig: string;
  /** `settings/prompts/`: the prompts the owner saved, one file each. */
  readonly prompts: string;
  /** `setup/`: what a new computer needs, for the owner and Athena to check. */
  readonly setup: string;
  /** `widgets/`: the widgets made for the owner, one file each, their data beside. */
  readonly widgets: string;
  /** `artifacts/`: the pages agents made to look at, one folder each, not for git. */
  readonly artifacts: string;
  /** `hooks/`: the owner's own hooks, one file each. */
  readonly hooks: string;
  /** `conversations/imports/`: copies of the owner's chats elsewhere, which they unpack there. */
  readonly imports: string;
  /** `skills/` and `agents/`: skills and agents for every project. */
  readonly skills: string;
  readonly agents: string;
  /** `studio/`: the code of the studios the owner and their agents make, one folder each. */
  readonly studioCode: string;
  /** `data/`: what each studio keeps, apart from its code and not for git. */
  readonly studioData: string;
  /** `state/`: the live conversation store, not for git; back it up as a snapshot. */
  readonly state: string;
  readonly durable: string;
};

/** The layout `workstation.json` records; a later layout raises it, and layout.ts moves an older folder to it. */
export const DATA_LAYOUT = 2;
const DEFAULT_DATA_FOLDER = "~/Workstation";
const LOCAL_FOLDER_SETTING = "workstation.folder";

export function dataFolderAt(root: string): DataFolder {
  const settings = join(root, "settings");
  const state = join(root, "state");
  return {
    root,
    marker: join(root, "workstation.json"),
    settings,
    preferences: join(settings, "preferences.json"),
    schedules: join(settings, "schedules.json"),
    studioConfig: join(settings, "studios.json"),
    surfaces: join(settings, "surfaces.json"),
    prompts: join(settings, "prompts"),
    setup: join(root, "setup"),
    hooks: join(root, "hooks"),
    widgets: join(root, "widgets"),
    artifacts: join(root, "artifacts"),
    imports: join(root, "conversations", "imports"),
    skills: join(root, "skills"),
    agents: join(root, "agents"),
    studioCode: join(root, "studio"),
    studioData: join(root, "data"),
    state,
    durable: join(state, "durable.sqlite"),
  };
}

/** An alternate machine folder gets its own `~` for owner data; naming the default leaves `~` alone. */
export function dataUserHome(home: Home, userHome = homedir()): string {
  const root = resolve(home.root);
  return root === defaultMachineHome(userHome) ? userHome : join(root, "user");
}

/** The owner's own, and Workstation Dev (dev/). */
export const COPIES = ["", "-dev"] as const;

export type Guarded = {
  /** Folders and files no agent may read or change. */
  hidden: readonly string[];
  /** Those they may read only. */
  readOnly: readonly string[];
  /** One of `readOnly`, where Core puts files down that it then uses itself. */
  staging?: string | undefined;
};

/**
 * What no agent may reach, or may only read: this computer's keys and records with the conversation store, and the
 * settings and the installed app. The same of the owner's usual Core
 * and its copies, when this one is a copy.
 */
export function guardedOf(home: Home, data: DataFolder): Guarded {
  const usual = defaultMachineHome(homedir());
  return {
    hidden: [
      ...[home.root, usual].flatMap((root) =>
        COPIES.map((copy) => `${root}${copy}`).flatMap((one) =>
          ["core", "logs", "backups"].map((name) => join(one, name)),
        ),
      ),
      data.state,
    ],
    readOnly: [
      ...[data.settings, data.marker, home.discovery],
      ...new Set([home.app, join(usual, "app")]),
      home.staging,
    ],
    staging: home.staging,
  };
}

/** `~` expanded against `userHome`; a relative or empty path means the default. */
function expandFolder(value: string, userHome: string): string {
  const text = value.trim() === "" ? DEFAULT_DATA_FOLDER : value.trim();
  const expanded =
    text === "~" || text.startsWith("~/")
      ? `${userHome}${text.slice(1)}`
      : text;
  return isAbsolute(expanded)
    ? resolve(expanded)
    : resolve(userHome, DEFAULT_DATA_FOLDER.slice(2));
}

/**
 * Where the owner's folder is: `WORKSTATION_DATA`, else the machine's own setting (Preferences › System), else
 * `~/Workstation` under `userHome`.
 */
export async function resolveDataFolder(
  home: Home,
  userHome: string,
  env: string | undefined = process.env.WORKSTATION_DATA,
): Promise<DataFolder> {
  if (env !== undefined && env.trim() !== "")
    return dataFolderAt(expandFolder(env, userHome));
  const usual = dataFolderAt(expandFolder("", userHome));
  let stored: { values?: Record<string, unknown> } | undefined;
  try {
    stored = readOrStop(
      home.localPreferences,
      asObject<{ values: Record<string, unknown> }>,
    );
  } catch (error) {
    // A new, empty folder in place of the owner's would look as if everything were lost. So the usual one is only taken
    // when it is in use, and the file does not name another.
    const text = await readFile(home.localPreferences, "utf8").catch(() => "");
    if (text.includes(LOCAL_FOLDER_SETTING) || !existsSync(usual.marker))
      throw error;
  }
  const chosen = stored?.values?.[LOCAL_FOLDER_SETTING];
  return typeof chosen === "string"
    ? dataFolderAt(expandFolder(chosen, userHome))
    : usual;
}

export const GITIGNORE = `# Written by Workstation. The live conversation store changes on every turn: back it up as a snapshot
# (setup/README.md), never commit it.
state/
# What studios keep, conversations' files, pages to look at, and what widgets show.
data/
artifacts/
conversations/
widgets/*.json
*.sqlite
*.sqlite-*
# Build caches, scratch files and keys.
node_modules/
.build/
.venv/
__pycache__/
scratch/
.env
`;

const SETUP_README = `# Setup

What a new computer needs before Workstation works as it did here. Athena reads this folder when she finds herself on a computer she has not seen, checks each item and asks the owner for what she cannot do herself.

- Sign in to model providers again: sign-ins never leave the computer they were made on.
- Clone the repositories the projects use, with \`gh repo clone\`, into the folders the projects name.
- List here anything else this computer needs (tools, timers, backups), and keep their scripts in scripts/.

The conversation store is state/durable.sqlite. Preferences, System, Backup copies it safely while Workstation runs. It opens only with the Pi Durable version that wrote it or a newer one.
`;

/** Makes the owner's folder and its parts when missing; files already there are left alone. */
export async function prepareDataFolder(data: DataFolder): Promise<void> {
  for (const dir of [
    ...[data.root, data.settings, data.setup, data.state],
    ...[data.studioCode, data.skills, data.agents, data.widgets, data.hooks],
  ])
    await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(data.state, 0o700);
  await writeIfMissing(
    data.marker,
    `${JSON.stringify({ layout: DATA_LAYOUT }, null, 2)}\n`,
  );
  await writeIfMissing(join(data.root, ".gitignore"), GITIGNORE);
  await writeIfMissing(join(data.setup, "README.md"), SETUP_README);
}

/**
 * Records this computer in the owner's folder's `workstation.json`, and says whether the folder has been used on
 * another computer before but not on this one: a new or reinstalled computer, whose setup Athena should check.
 */
export async function noteComputer(
  home: Home,
  data: DataFolder,
  log: Pick<Logger, "warn"> = silentLogger,
): Promise<boolean> {
  let id = (await readFile(home.computerId, "utf8").catch(() => "")).trim();
  if (id === "") {
    id = randomUUID();
    await writePrivateFile(home.computerId, `${id}\n`);
  }
  // A missing or damaged marker is written again.
  const marker = readOrSetAside(data.marker, asRecord<unknown>, log) ?? {};
  const computers = Array.isArray(marker.computers)
    ? marker.computers.filter(
        (item): item is string => typeof item === "string",
      )
    : [];
  if (computers.includes(id)) return false;
  await writePrivateFile(
    data.marker,
    `${JSON.stringify({ layout: DATA_LAYOUT, ...marker, computers: [...computers, id] }, null, 2)}\n`,
  );
  return computers.length > 0;
}

async function writeIfMissing(path: string, content: string): Promise<void> {
  try {
    const handle = await open(path, "wx", 0o600);
    try {
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}

/** Create the folders if missing and make sure they are owner-only. */
export async function prepareHome(home: Home): Promise<void> {
  for (const dir of [home.root, home.core, home.staging]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
  }
}

export async function emptyStaging({ staging }: Home): Promise<void> {
  for (const name of await readdir(staging))
    await rm(join(staging, name), { recursive: true, force: true });
}

/** Write a file owner-only, atomically: a reader sees the old content or the new, never a part. */
export async function writePrivateFile(
  path: string,
  content: string,
): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  const handle = await open(temp, "w", 0o600);
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await chmod(temp, 0o600);
  await rename(temp, path);
}

export async function removeFile(path: string): Promise<void> {
  await rm(path, { force: true });
}
