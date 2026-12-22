// A preview of Workstation from its dev worktree: a second Core, serving the dev worktree's web app, on its own port,
// with a copy of the owner's data home, so the owner can try a change with their real projects and sign-ins before it
// is merged. It never runs against the live home. Athena runs it with admin_dev; the owner can too:
//
//   node scripts/preview.ts start [--tree <checkout>] [--port 7531] [--empty]   (default: the dev worktree, else this
//                                                     checkout; the first free port from 7531 unless --port)
//   node scripts/preview.ts stop [--empty]
//   node scripts/preview.ts status [--empty]
//   node scripts/preview.ts screenshot --out <new.png> [--route '/#/gallery']
//                                      [--width 1440] [--height 900] [--theme light|dark]
//
// The copy is `<home>-preview` (`~/.workstation-preview`), owner-only, made fresh on each start: the machine folder's
// files and the owner's folder (at `user/Workstation` inside the copy), the conversation store copied consistently
// (VACUUM INTO), without the locks, the discovery file, the logs or the schedules (so the preview never repeats the
// owner's scheduled work), and with interrupted turns left alone. Project folders
// are the owner's real ones: what a preview agent changes there is real. Prints one JSON line.
//
// Started by an agent (`--agent`, or from an agent's shell) the copy is `<home>-try` instead, without the sign-ins,
// secrets and yeses, and its Core runs inside the fence (docs/designs/safety.md).
//
// `--empty` is for drills: a Core with an empty home of its own (`<home>-empty`, wiped on each start), nothing of the
// owner's copied, and the scripted stub model. It runs beside a normal preview; pass `--empty` to stop it as well.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { fenced, openFence } from "../apps/core/src/fence/fence.ts";
import { guard } from "../apps/core/src/fence/guard.ts";
import { needSystemProgram } from "../apps/core/src/fence/system-programs.ts";
import {
  dataFolderAt,
  dataUserHome,
  guardedOf,
  resolveDataFolder,
  resolveHome,
} from "../apps/core/src/storage/home.ts";
import {
  LIVE_CORE_PORT,
  type PreviewState as State,
  screenshot,
} from "./preview-screenshot.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    tree: { type: "string" },
    port: { type: "string" },
    home: { type: "string" },
    route: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    theme: { type: "string" },
    out: { type: "string" },
    empty: { type: "boolean", default: false },
    agent: { type: "boolean", default: false },
  },
});
const action = positionals[0] ?? "status";
const live = resolve(resolveHome(values.home).root);
const empty = values.empty === true;
// An agent runs what it wrote itself, so it gets none of the owner's keys, also when it starts this from its own shell,
// where those are not there.
const forAgent =
  values.agent === true ||
  (existsSync(join(live, "core")) && !existsSync(join(live, "core", "token")));
const preview = `${live}-${empty ? "empty" : forAgent ? "try" : "preview"}`;
const stateFile = join(preview, "preview.json");

const say = (value: Record<string, unknown>) =>
  console.log(JSON.stringify(value));

function readState(): State | undefined {
  try {
    return JSON.parse(readFileSync(stateFile, "utf8")) as State;
  } catch {
    return undefined;
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function stop(): Promise<boolean> {
  const state = readState();
  if (state === undefined || !alive(state.pid)) {
    rmSync(stateFile, { force: true });
    return false;
  }
  // The preview runs in a process group of its own: stop all of it.
  try {
    process.kill(-state.pid, "SIGTERM");
  } catch {
    process.kill(state.pid, "SIGTERM");
  }
  for (let waited = 0; waited < 100 && alive(-state.pid); waited++)
    await new Promise((done) => setTimeout(done, 100));
  if (alive(-state.pid)) process.kill(-state.pid, "SIGKILL");
  rmSync(stateFile, { force: true });
  return true;
}

/** The dev worktree beside the repository this script is in. */
function defaultTree(): string {
  const here = dirname(new URL(import.meta.url).pathname);
  const common = execFileSync(
    "git",
    ["-C", here, "rev-parse", "--path-format=absolute", "--git-common-dir"],
    { encoding: "utf8" },
  ).trim();
  const top = dirname(common);
  // The dev worktree when there is one, otherwise the checkout itself.
  const dev = join(dirname(top), `${basename(top)}-dev`);
  return existsSync(join(dev, ".git")) ? dev : top;
}

/** A consistent copy of a database another process is writing. */
function copyDatabase(from: string, to: string): void {
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
}

/** Sign-ins, secrets, and what the owner said yes to. */
const KEYS = new Set([
  "credentials.json",
  "secrets.json",
  "secrets.key",
  "sessions.json",
  "providers.json",
  "hooks.json",
  "widgets.json",
]);

/** The command line for the code of `tree`: kept from the owner's own Core when an agent started this. */
async function apart(
  command: string,
  args: string[],
): Promise<[string, string[]]> {
  if (!forAgent) return [command, args];
  const machine = resolveHome(live);
  guard(
    guardedOf(machine, await resolveDataFolder(machine, dataUserHome(machine))),
  );
  await openFence();
  return fenced(command, args, { outlives: true });
}

/** A fresh owner-only copy of the live machine folder and the owner's folder, for the preview. */
async function snapshot(): Promise<void> {
  rmSync(preview, { recursive: true, force: true });
  mkdirSync(join(preview, "core"), { recursive: true, mode: 0o700 });
  chmodSync(preview, 0o700);
  // Copy machine settings and provider sign-ins, but let Core create a fresh owner token.
  const core = join(live, "core");
  for (const name of existsSync(core) ? readdirSync(core) : []) {
    if (
      name === "token" ||
      (forAgent && KEYS.has(name)) ||
      name.startsWith("core.lock") ||
      name === "search.sqlite" ||
      /\.(sqlite-wal|sqlite-shm|tmp)$/.test(name)
    )
      continue;
    cpSync(join(core, name), join(preview, "core", name), { recursive: true });
  }
  if (existsSync(join(live, "studios")))
    cpSync(join(live, "studios"), join(preview, "studios"), {
      recursive: true,
    });
  // The owner's folder stays theirs: the preview keeps its own copy, at the default place inside the copied home.
  const machine = resolveHome(live);
  const { root: from, durable } = await resolveDataFolder(
    machine,
    dataUserHome(machine),
  );
  const local = join(preview, "core", "preferences.json");
  if (existsSync(local)) {
    const stored = JSON.parse(readFileSync(local, "utf8")) as {
      values?: Record<string, unknown>;
    };
    if (stored.values !== undefined) delete stored.values["workstation.folder"];
    writeFileSync(local, `${JSON.stringify(stored, null, 2)}\n`, {
      mode: 0o600,
    });
  }
  const to = dataFolderAt(join(preview, "user", "Workstation"));
  // Athena's folder, settings without the schedules (the preview never repeats the owner's scheduled work), setup,
  // studios' data, the projects' notes and lead files, and the conversation store.
  const parts = [
    "workstation.json",
    "coordinator",
    "settings",
    "setup",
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
      mkdirSync(dirname(join(to.root, part)), { recursive: true });
      cpSync(join(from, part), join(to.root, part), { recursive: true });
    }
  rmSync(to.schedules, { force: true });
  if (existsSync(durable)) {
    mkdirSync(to.state, { recursive: true });
    copyDatabase(durable, to.durable);
  }
  execFileSync(needSystemProgram("chmod"), ["-R", "go-rwx", preview]);
}

/** Whether nothing listens on `port` at Core's address. */
function portFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
  });
}

/**
 * The port to start on, checked before anything is copied or built: the one asked for, which must be free, else the
 * first free one from 7531. Something else on the port (an older preview with another home, a test Core) would make the
 * new Core exit after its snapshot had already replaced the last one.
 */
async function choosePort(running: State | undefined): Promise<number> {
  const free = async (port: number) =>
    (running !== undefined && alive(running.pid) && running.port === port) ||
    (await portFree(port));
  if (values.port !== undefined) {
    const port = Number(values.port);
    if (port === LIVE_CORE_PORT)
      throw new Error("The live Core port is reserved; choose a preview port.");
    if (!Number.isInteger(port) || port <= 0 || port > 65535)
      throw new Error(`Not a port: ${values.port}.`);
    if (!(await free(port)))
      throw new Error(
        `Port ${port} is in use by another program; stop it or leave --port out to take a free one.`,
      );
    return port;
  }
  for (let port = 7531; port < 7551; port++) if (await free(port)) return port;
  throw new Error("No free port between 7531 and 7550.");
}

function run(command: string, args: string[], cwd: string): void {
  execFileSync(command, args, {
    cwd,
    stdio: ["ignore", "ignore", "pipe"],
    timeout: 15 * 60 * 1000,
  });
}

async function start(): Promise<void> {
  const tree = resolve(values.tree ?? defaultTree());
  if (resolve(preview) === live)
    throw new Error("The preview home is the live home.");
  if (!existsSync(join(live, "core")))
    throw new Error(
      `${live} is not a Workstation machine folder (no core/ inside): pass the machine home, such as ~/.workstation.`,
    );
  if (!existsSync(join(tree, "apps", "core", "src", "main.ts")))
    throw new Error(`No Workstation checkout at ${tree}.`);
  // Chosen before the old preview stops, so a refusal leaves it running; its own port counts as free.
  const port = await choosePort(readState());
  await stop();
  if (empty) {
    rmSync(preview, { recursive: true, force: true });
    mkdirSync(join(preview, "core"), { recursive: true, mode: 0o700 });
    chmodSync(preview, 0o700);
  } else await snapshot();
  // The dev worktree has only what git tracks: install and build there.
  for (const args of [
    ["install", "--frozen-lockfile", "--prefer-offline"],
    ["--filter", "@workstation/web", "build"],
  ])
    run(...(await apart("pnpm", args)), tree);
  const log = openSync(join(preview, "preview.log"), "a", 0o600);
  const child = spawn(
    ...(await apart(process.execPath, [
      join(tree, "apps", "core", "src", "main.ts"),
      "--port",
      String(port),
    ])),
    {
      cwd: tree,
      detached: true,
      stdio: ["ignore", log, log],
      env: {
        ...process.env,
        WORKSTATION_HOME: preview,
        WORKSTATION_DATA: "",
        WORKSTATION_CORE_PORT: String(port),
        WORKSTATION_NO_RESUME: "1",
        WORKSTATION_SCRIPTED: empty ? "1" : "",
      },
    },
  );
  child.unref();
  const state: State = {
    pid: child.pid ?? 0,
    port,
    tree,
    startedAt: new Date().toISOString(),
  };
  writeFileSync(stateFile, `${JSON.stringify(state)}\n`, { mode: 0o600 });
  const discovery = join(preview, "core.json");
  for (let waited = 0; waited < 600 && !existsSync(discovery); waited++) {
    if (!alive(state.pid))
      throw new Error(
        `The preview stopped while starting; see ${join(preview, "preview.log")}.`,
      );
    await new Promise((done) => setTimeout(done, 100));
  }
  const { url } = JSON.parse(readFileSync(discovery, "utf8")) as {
    url: string;
  };
  say({
    ok: true,
    url,
    login: await loginLink(url),
    pid: state.pid,
    tree,
    home: preview,
  });
}

/** A one-time sign-in link for the preview, from its own owner token. */
async function loginLink(url: string): Promise<string | undefined> {
  const token = readFileSync(join(preview, "core", "token"), "utf8").trim();
  const response = await fetch(`${url}/api/login-links`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) return undefined;
  return ((await response.json()) as { url: string }).url;
}

try {
  if (action === "start") await start();
  else if (action === "stop") say({ ok: true, stopped: await stop() });
  else if (action === "screenshot") {
    if (
      positionals.length !== 1 ||
      values.port !== undefined ||
      values.tree !== undefined
    )
      throw new Error(
        "Screenshots use the managed preview for this home; do not pass a port, tree or URL.",
      );
    say({ ok: true, path: await screenshot(preview, readState(), values) });
  } else if (action === "status") {
    const state = readState();
    const running = state !== undefined && alive(state.pid);
    say({
      ok: true,
      running,
      ...(running && state !== undefined
        ? {
            url: `http://127.0.0.1:${state.port}`,
            login: await loginLink(`http://127.0.0.1:${state.port}`).catch(
              () => undefined,
            ),
            tree: state.tree,
            startedAt: state.startedAt,
          }
        : {}),
      home: preview,
    });
  } else throw new Error("Use start, stop, status or screenshot.");
} catch (error) {
  say({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
}
