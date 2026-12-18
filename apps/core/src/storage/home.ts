// Where Core keeps its files: `~/.workstation` (or `WORKSTATION_HOME`), with Core's own data in `core/`.
// Everything is owner-only: folders 0700, files 0600.
import { chmod, mkdir, open, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export type Home = {
  /** `~/.workstation` */
  readonly root: string;
  /** `~/.workstation/core` */
  readonly core: string;
  /** The discovery file other programs read to find a running Core. */
  readonly discovery: string;
  /** Held locked while a Core runs. */
  readonly lock: string;
  /** Durable's storage. */
  readonly durable: string;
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
  /** The owner's preferences and key rules. */
  readonly preferences: string;
  /** The owner's schedules and an agent's. */
  readonly schedules: string;
  /** Core's log files. */
  readonly logs: string;
  /** Installed and personal studios, one folder each; and their data, kept apart from their code. */
  readonly studios: string;
  readonly studioData: string;
  /** Which studios are switched on, and the extra folders Core looks in for studios. */
  readonly studioConfig: string;
  /** Tokens and cost per day, counted from the running total. */
  readonly usageDays: string;
  /** The routing model's decisions, one JSON line each. */
  readonly routing: string;
};

export function resolveHome(
  root = process.env.WORKSTATION_HOME ?? join(homedir(), ".workstation"),
): Home {
  const core = join(root, "core");
  return {
    root,
    core,
    discovery: join(root, "core.json"),
    lock: join(core, "core.lock"),
    durable: join(core, "durable.sqlite"),
    token: join(core, "token"),
    sessions: join(core, "sessions.json"),
    credentials: join(core, "credentials.json"),
    secrets: join(core, "secrets.json"),
    secretsKey: join(core, "secrets.key"),
    deviceId: join(core, "device-id"),
    preferences: join(core, "preferences.json"),
    schedules: join(core, "schedules.json"),
    logs: join(root, "logs"),
    studios: join(root, "studios"),
    studioData: join(root, "studio-data"),
    studioConfig: join(core, "studios.json"),
    usageDays: join(core, "usage-days.json"),
    routing: join(core, "routing.jsonl"),
  };
}

/** Create the folders if missing and make sure they are owner-only. */
export async function prepareHome(home: Home): Promise<void> {
  for (const dir of [home.root, home.core]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
  }
}

/** Write a file owner-only, atomically: a reader sees the old content or the new, never a part. */
export async function writePrivateFile(
  path: string,
  content: string,
): Promise<void> {
  const temp = `${path}.${process.pid}.tmp`;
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
