// Workstation Dev: the code of this folder, running live beside the Workstation that is installed. Saving a file changes
// the page at once, and starts its Core again. It has a name, an address and data of its own:
//
//   http://dev.localhost:5174   its page, always there, which signs a browser in by itself (apps/web/dev.ts)
//   ~/.workstation-dev          all it keeps, the owner's folder too (`user/Workstation` in it). Delete it at any time
//
//   node scripts/dev.ts core [--tree <checkout>]   its Core alone (`mise run dev:core`)
//   node scripts/dev.ts web [--tree <checkout>]    its page, and Core (`mise run dev:web`)
//   node scripts/dev.ts desktop                    its desktop app, and the two it needs (`mise run dev:desktop`)
//   node scripts/dev.ts stop                       all of them (`mise run dev:stop`)
//   node scripts/dev.ts reset                      deletes ~/.workstation-dev; starts again what ran
//   node scripts/dev.ts status
//
// What runs already is left as it is. Dev runs from one checkout at a time: started from another one, it moves there.
// The desktop app is in dev/window.ts. All of its programs run inside the fence (docs/designs/safety.md), where they can change ~/.workstation-dev and
// nothing else: neither the code nor anything of the installed Workstation's. Caches and /tmp in there are its own. Where systemd is there, each has a limit on
// its memory, and lives on when the terminal closes.
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fenced, openFence } from "../apps/core/src/fence/fence.ts";
import { guard } from "../apps/core/src/fence/guard.ts";
import { HOST } from "../apps/core/src/shared/address.ts";
import { readJson } from "../apps/core/src/storage/app.ts";
import {
  dataUserHome,
  guardedOf,
  resolveDataFolder,
} from "../apps/core/src/storage/home.ts";
import {
  CORE_PORT,
  environment,
  HOME,
  inside,
  limited,
  machine,
  PAGE,
  PAGE_PORT,
  short,
} from "./dev/places.ts";
import { closeWindow, holdWindow, isOpen, openWindow } from "./dev/window.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { tree: { type: "string" } },
});
const action = positionals[0] ?? "status";
/** What runs. Not in that folder, which may be deleted meanwhile; the computer clears this place when it restarts. */
const NOTE = join(
  process.env.XDG_RUNTIME_DIR ?? tmpdir(),
  PAGE_PORT === 5174
    ? "workstation-dev.json"
    : `workstation-dev-${PAGE_PORT}.json`,
);

/** Its two programs, each by its group. The desktop app keeps account of itself. */
type Program = "core" | "web";
type Note = { tree: string } & Partial<Record<Program, number>>;

const isThere = (group: number): boolean => {
  try {
    process.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
};

/** Whether a group is there and still one of Dev's: a number is given again some day. */
function runs(group: number | undefined): group is number {
  if (group === undefined) return false;
  try {
    return readFileSync(`/proc/${group}/cmdline`, "utf8").includes(HOME);
  } catch {
    return false;
  }
}

const running = (): Note | undefined => {
  const note = readJson<Note>(NOTE);
  return note !== undefined && (runs(note.core) || runs(note.web))
    ? note
    : undefined;
};

/** Closes the desktop app and stops the two programs. False when nothing ran. */
async function stop(): Promise<boolean> {
  const wasOpen = isOpen();
  await closeWindow();
  return (await stopPrograms()) || wasOpen;
}

async function stopPrograms(): Promise<boolean> {
  const note = running();
  if (note === undefined) return false;
  await end([note.web, note.core].filter(runs));
  rmSync(NOTE, { force: true });
  return true;
}

async function end(groups: number[]): Promise<void> {
  const tell = (signal: NodeJS.Signals) => {
    for (const group of groups)
      try {
        process.kill(-group, signal);
      } catch {
        // It ended.
      }
  };
  tell("SIGTERM");
  for (let waited = 0; waited < 10_000 && groups.some(isThere); waited += 100)
    await new Promise((done) => setTimeout(done, 100));
  tell("SIGKILL");
}

const free = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(port, HOST, () => probe.close(() => done(true)));
  });

const logOf = (name: string) => join(HOME, `${name}.log`);

const PROGRAMS: Readonly<
  Record<
    Program,
    { folder: string; program: string[]; port: number; answers: string }
  >
> = {
  core: {
    folder: "apps/core",
    program: ["--watch", "--watch-preserve-output", "src/main.ts", "--dev"],
    port: CORE_PORT,
    answers: `http://${HOST}:${CORE_PORT}/`,
  },
  web: {
    folder: "apps/web",
    program: [
      // Node reads its settings as they are; else Vite first writes a file beside the code, which it cannot here.
      ...["node_modules/vite/bin/vite.js", "--configLoader", "native"],
      ...["--clearScreen", "false"],
    ],
    port: PAGE_PORT,
    answers: `http://${HOST}:${PAGE_PORT}/favicon.svg`,
  },
};

/** Starts one of the two inside the fence, and gives its group. */
function launch(name: Program, limit: string[], tree: string): number {
  const { program } = PROGRAMS[name];
  const [command = "", ...args] = [
    ...limit,
    ...inside(process.execPath, program),
  ];
  const log = openSync(logOf(name), "w", 0o600);
  const child = spawn(command, args, {
    cwd: join(tree, PROGRAMS[name].folder),
    detached: true,
    stdio: ["ignore", log, log],
    env: {
      ...environment(),
      WORKSTATION_DEV: HOME,
      WORKSTATION_CORE_PORT: String(CORE_PORT),
      WORKSTATION_WEB_PORT: String(PAGE_PORT),
      // It answers from the scripted model until a provider is connected in it.
      WORKSTATION_SCRIPTED: "1",
    },
  });
  child.unref();
  return child.pid ?? 0;
}

async function answers(name: string, url: string, group: number) {
  for (const until = Date.now() + 60_000; Date.now() < until; ) {
    if (await fetch(url).catch(() => undefined)) return;
    if (!runs(group)) break;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`It did not start. See ${short(logOf(name))}.`);
}

/** Without the fence the code in development could change the installed Workstation's data. */
async function fenceIn(): Promise<void> {
  guard(
    guardedOf(machine, await resolveDataFolder(machine, dataUserHome(machine))),
  );
  const fence = await openFence();
  if (!fence.on) throw new Error(`The fence does not work here: ${fence.why}.`);
}

/** Starts those of the two that do not run yet. */
async function start(tree: string, wanted: Program[]): Promise<void> {
  if (!existsSync(join(tree, "apps/core/src/main.ts")))
    throw new Error(`No Workstation checkout at ${tree}.`);
  if (running()?.tree !== tree) await stopPrograms();
  const now = running();
  const missing = wanted.filter((name) => !runs(now?.[name]));
  for (const { port } of missing.map((name) => PROGRAMS[name]))
    if (!(await free(port)))
      throw new Error(`Another program has port ${port}. Stop it first.`);
  await fenceIn();
  if (missing.length === 0) return;
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  if (now === undefined && !isOpen())
    rmSync(join(HOME, "tmp"), { recursive: true, force: true });
  const install = ["install", "--frozen-lockfile", "--prefer-offline"];
  execFileSync(...fenced("pnpm", install, { write: [tree] }), {
    cwd: tree,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const limit = limited();
  const started = missing.map(
    (name) => [name, launch(name, limit, tree)] as const,
  );
  const note: Note = { ...now, tree, ...Object.fromEntries(started) };
  writeFileSync(NOTE, `${JSON.stringify(note)}\n`, { mode: 0o600 });
  try {
    for (const [name, group] of started)
      await answers(name, PROGRAMS[name].answers, group);
  } catch (error) {
    // What ran before goes on.
    await end(started.map(([, group]) => group));
    throw error;
  }
}

const here = resolve(values.tree ?? join(import.meta.dirname, ".."));

/** What runs, and where to find it. */
function said(): string {
  const note = running();
  if (note === undefined) return "Workstation Dev is not running.";
  return [
    `Core: ${runs(note.core) ? `http://${HOST}:${CORE_PORT}` : "off"}`,
    `Page: ${runs(note.web) ? PAGE : "off (mise run dev:web)"}`,
    `Desktop app: ${isOpen() ? "open" : "closed (mise run dev:desktop)"}`,
    `Code: ${short(note.tree)}`,
    `Data: ${short(HOME)}`,
  ].join("\n");
}

try {
  if (action === "core" || action === "web") {
    await start(here, action === "core" ? ["core"] : ["core", "web"]);
    console.log(said());
  } else if (action === "stop")
    console.log(
      (await stop()) ? "Stopped." : "Workstation Dev is not running.",
    );
  else if (action === "reset") {
    const note = running();
    const ran = (["core", "web"] as const).filter((name) => runs(note?.[name]));
    const wasOpen = isOpen();
    await stop();
    // Go makes what it keeps read-only, and then it could not be deleted.
    if (existsSync(HOME)) execFileSync("chmod", ["-R", "u+w", HOME]);
    rmSync(HOME, { recursive: true, force: true });
    if (note !== undefined) {
      await start(note.tree, ran);
      if (wasOpen) await openWindow(note.tree);
    }
    console.log(
      `Deleted ${short(HOME)}.${note === undefined ? "" : `\n${said()}`}`,
    );
  } else if (action === "desktop") {
    // From the checkout that Dev runs already, unless another is named. The app shows the live page, so it needs both.
    const tree = values.tree === undefined ? (running()?.tree ?? here) : here;
    await start(tree, ["core", "web"]);
    await openWindow(tree);
    console.log(said());
  } else if (action === "hold-window") {
    await fenceIn();
    await holdWindow();
  } else if (action === "status") console.log(said());
  else throw new Error("Use core, web, desktop, stop, reset or status.");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
