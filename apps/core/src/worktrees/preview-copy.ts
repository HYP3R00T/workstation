// The copy of the owner's data a preview runs on (scripts/preview.ts): owner-only, made fresh on each start. For an
// agent's preview Core makes it, because the script, which agents can change, then runs inside the fence, where most of
// what is copied is not there.
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { copyDatabase } from "../storage/database-copy.ts";
import {
  dataFolderAt,
  dataUserHome,
  resolveDataFolder,
  resolveHome,
} from "../storage/home.ts";

/**
 * What a copy gets of the machine folder. Everything else stays behind, also a file that is new there: secrets, browsers'
 * sign-ins, those of services and of the desktop app, and what the owner said yes to.
 */
const TAKEN = [
  "preferences.json",
  "computer-id",
  "usage-days.json",
  "subscriptions.json",
  "spending.json",
  "activity.json",
];
/** What its models need besides, for the owner's own copy. */
const SIGN_INS = ["credentials.json", "providers.json", "device-id"];
/** Where a copy is made, out of agents' reach, so nothing in it is swapped for a link meanwhile. */
const MAKING = "preview-new";

/** Copies the machine folder `live` and the owner's folder to `to`; with the
 * sign-ins to models only for the owner's own. */
export async function copyForPreview({
  live,
  to,
  keys,
  data,
}: {
  live: string;
  to: string;
  keys: boolean;
  data?: string | undefined;
}): Promise<void> {
  const core = join(live, "core");
  let making = join(core, MAKING);
  try {
    rmSync(making, { recursive: true, force: true });
    mkdirSync(join(making, "core"), { recursive: true, mode: 0o700 });
  } catch {
    // Inside the fence, where an agent started it itself: that folder is closed, and there is little to copy.
    making = `${to}-new`;
    rmSync(making, { recursive: true, force: true });
    mkdirSync(join(making, "core"), { recursive: true, mode: 0o700 });
  }
  chmodSync(making, 0o700);
  for (const name of keys ? [...TAKEN, ...SIGN_INS] : TAKEN)
    if (existsSync(join(core, name)))
      cpSync(join(core, name), join(making, "core", name));
  if (keys) signInsOnly(join(making, "core", "credentials.json"));
  if (existsSync(join(live, "studios")))
    cpSync(join(live, "studios"), join(making, "studios"), {
      recursive: true,
      // Where programs keep keys beside their code.
      filter: (path) => !/^\.env(\.|$)/.test(basename(path)),
    });
  // The owner's folder stays theirs: the preview keeps its own copy, at the default place inside the copied home.
  const machine = resolveHome(live);
  const { root: from, durable } = await resolveDataFolder(
    machine,
    dataUserHome(machine),
    data,
  );
  const local = join(making, "core", "preferences.json");
  if (existsSync(local)) {
    const stored = JSON.parse(readFileSync(local, "utf8")) as {
      values?: Record<string, unknown>;
    };
    if (stored.values !== undefined) delete stored.values["workstation.folder"];
    writeFileSync(local, `${JSON.stringify(stored, null, 2)}\n`, {
      mode: 0o600,
    });
  }
  const own = dataFolderAt(join(making, "user", "Workstation"));
  // Athena's folder, settings without the schedules (the preview never repeats the owner's scheduled work), setup,
  // studios' data, the projects' notes and lead files, and the conversation store.
  const parts = [
    "workstation.json",
    "coordinator",
    "settings",
    "setup",
    ...["data", "skills", "agents", "widgets"],
    // The names before layout 2.
    "studios",
  ];
  if (existsSync(join(from, "projects")))
    for (const project of readdirSync(join(from, "projects")))
      parts.push(
        join("projects", project, "notes.md"),
        join("projects", project, "lead.md"),
      );
  for (const part of parts)
    if (existsSync(join(from, part))) {
      mkdirSync(dirname(join(own.root, part)), { recursive: true });
      cpSync(join(from, part), join(own.root, part), { recursive: true });
    }
  rmSync(own.schedules, { force: true });
  if (existsSync(durable)) {
    mkdirSync(own.state, { recursive: true });
    copyDatabase(durable, own.durable);
  }
  ownerOnly(making);
  rmSync(to, { recursive: true, force: true });
  renameSync(making, to);
}

/**
 * Takes out what renews a sign-in: a provider gives a new one at each renewal and ends the old one, so a copy that
 * renews signs the owner's Workstation out. The copy's sign-ins last until they run out, some hours.
 */
function signInsOnly(path: string): void {
  if (!existsSync(path)) return;
  const stored = JSON.parse(readFileSync(path, "utf8")) as {
    credentials?: Record<string, { refresh?: string }>;
  };
  for (const one of Object.values(stored.credentials ?? {}))
    if (one.refresh !== undefined) one.refresh = "";
  writeFileSync(path, `${JSON.stringify(stored)}\n`, { mode: 0o600 });
}

/** Takes everyone else's rights away. Links are left alone. */
function ownerOnly(folder: string): void {
  chmodSync(folder, 0o700);
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) ownerOnly(path);
    else if (entry.isFile()) chmodSync(path, 0o600);
  }
}
