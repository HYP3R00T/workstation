// Workstation Dev: the code of this folder, running live beside the Workstation that is installed. Saving a file changes
// the page at once, and starts its Core again. It has a name, an address and data of its own:
//
//   http://dev.localhost:5174   its page, always there, which signs a browser in by itself (apps/web/dev.ts)
//   ~/.workstation-dev          all it keeps, the owner's folder too (`user/Workstation` in it). Delete it at any time
//
//   node scripts/dev.ts start [--tree <checkout>]   from this checkout, or another one; also to go over to that
//   node scripts/dev.ts desktop                     opens its desktop app; starts Dev first when it does not run
//   node scripts/dev.ts stop
//   node scripts/dev.ts reset                       deletes ~/.workstation-dev; starts again when it ran
//   node scripts/dev.ts status
//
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

type Note = { tree: string; core: number; web: number };

const isThere = (group: number): boolean => {
  try {
    process.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
};

/** Whether a group is there and still one of Dev's: a number is given again some day. */
function runs(group: number): boolean {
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

async function stop(): Promise<boolean> {
  await closeWindow();
  return stopPrograms();
}

async function stopPrograms(): Promise<boolean> {
  const note = running();
  if (note === undefined) return false;
  const groups = [note.web, note.core].filter(runs);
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
  rmSync(NOTE, { force: true });
  return true;
}

const free = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(port, HOST, () => probe.close(() => done(true)));
  });

const logOf = (name: string) => join(HOME, `${name}.log`);

/** Starts one of the two inside the fence, and gives its group. */
function launch(
  name: string,
  limit: string[],
  cwd: string,
  program: string[],
): number {
  const [command = "", ...args] = [
    ...limit,
    ...inside(process.execPath, program),
  ];
  const log = openSync(logOf(name), "w", 0o600);
  const child = spawn(command, args, {
    cwd,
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

async function start(tree: string): Promise<void> {
  if (!existsSync(join(tree, "apps/core/src/main.ts")))
    throw new Error(`No Workstation checkout at ${tree}.`);
  await stopPrograms();
  for (const port of [CORE_PORT, PAGE_PORT])
    if (!(await free(port)))
      throw new Error(`Another program has port ${port}. Stop it first.`);
  await fenceIn();
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  if (!isOpen()) rmSync(join(HOME, "tmp"), { recursive: true, force: true });
  const install = ["install", "--frozen-lockfile", "--prefer-offline"];
  execFileSync(...fenced("pnpm", install, { write: [tree] }), {
    cwd: tree,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const limit = limited();
  const core = launch("core", limit, join(tree, "apps/core"), [
    ...["--watch", "--watch-preserve-output", "src/main.ts", "--dev"],
  ]);
  const web = launch("web", limit, join(tree, "apps/web"), [
    // Node reads its settings as they are; else Vite first writes a file beside the code, which it cannot here.
    ...["node_modules/vite/bin/vite.js", "--configLoader", "native"],
    ...["--clearScreen", "false"],
  ]);
  writeFileSync(
    NOTE,
    `${JSON.stringify({ tree, core, web } satisfies Note)}\n`,
    { mode: 0o600 },
  );
  try {
    await answers("core", `http://${HOST}:${CORE_PORT}/`, core);
    await answers("web", `http://${HOST}:${PAGE_PORT}/favicon.svg`, web);
  } catch (error) {
    await stop();
    throw error;
  }
}

const here = resolve(values.tree ?? join(import.meta.dirname, ".."));
const said = (tree: string) =>
  `Workstation Dev runs: ${PAGE}\nCode: ${short(tree)}\nData: ${short(HOME)}`;

try {
  if (action === "start") {
    await start(here);
    console.log(said(here));
  } else if (action === "stop")
    console.log(
      (await stop()) ? "Stopped." : "Workstation Dev is not running.",
    );
  else if (action === "reset") {
    const tree = running()?.tree;
    const wasOpen = isOpen();
    await stop();
    // Go makes what it keeps read-only, and then it could not be deleted.
    if (existsSync(HOME)) execFileSync("chmod", ["-R", "u+w", HOME]);
    rmSync(HOME, { recursive: true, force: true });
    if (tree !== undefined) {
      await start(tree);
      if (wasOpen) await openWindow(tree);
    }
    console.log(
      `Deleted ${short(HOME)}.${tree === undefined ? "" : `\n${said(tree)}`}`,
    );
  } else if (action === "desktop") {
    // From the checkout that Dev runs already, unless another is named.
    const now = running()?.tree;
    const tree = values.tree === undefined ? (now ?? here) : here;
    if (now === tree) await fenceIn();
    else await start(tree);
    await openWindow(tree);
    console.log(`The desktop app is open.\n${said(tree)}`);
  } else if (action === "hold-window") {
    await fenceIn();
    await holdWindow();
  } else if (action === "status") {
    const note = running();
    console.log(
      note === undefined ? "Workstation Dev is not running." : said(note.tree),
    );
  } else throw new Error("Use start, desktop, stop, reset or status.");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
