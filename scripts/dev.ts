// Workstation Dev: the code of this folder, running live beside the Workstation that is installed. Saving a file changes
// the page at once, and starts its Core again. It has a name, an address and data of its own:
//
//   http://dev.localhost:5174   its page, always there, which signs a browser in by itself (apps/web/dev.ts)
//   ~/.workstation-dev          all it keeps, the owner's folder too (`user/Workstation` in it). Delete it at any time
//
//   node scripts/dev.ts start [--tree <checkout>]   from this checkout, or another one; also to go over to that
//   node scripts/dev.ts stop
//   node scripts/dev.ts reset                       deletes ~/.workstation-dev; starts again when it ran
//   node scripts/dev.ts status
//
// Both of its programs run inside the fence (docs/designs/safety.md), where they can change ~/.workstation-dev and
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
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fenced, openFence } from "../apps/core/src/fence/fence.ts";
import { guard } from "../apps/core/src/fence/guard.ts";
import {
  caches,
  homeNow,
  knownHosts,
  NOTES,
} from "../apps/core/src/fence/reach.ts";
import { systemProgram } from "../apps/core/src/fence/system-programs.ts";
import { DEV_NAME, HOST } from "../apps/core/src/shared/address.ts";
import { readJson } from "../apps/core/src/storage/app.ts";
import {
  dataUserHome,
  guardedOf,
  resolveDataFolder,
  resolveHome,
} from "../apps/core/src/storage/home.ts";

const CORE_PORT = 7432;
const PAGE_PORT = 5174;
const PAGE = `http://${DEV_NAME}:${PAGE_PORT}`;
/** The most memory each may take: this computer has run out before. */
const MEMORY = "1500M";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { tree: { type: "string" } },
});
const action = positionals[0] ?? "status";
const machine = resolveHome();
/** One of the copies the fence knows (`COPIES`), so agents see none of its keys. */
const HOME = `${resolve(machine.root)}-dev`;
/** What runs. Not in that folder, which may be deleted meanwhile; the computer clears this place when it restarts. */
const NOTE = join(
  process.env.XDG_RUNTIME_DIR ?? tmpdir(),
  "workstation-dev.json",
);
const short = (path: string) => path.replace(homedir(), "~");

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

/** The start of a command that gives what it runs a group and a limit of its own, where systemd can. */
function limited(): string[] {
  const program = systemProgram("systemd-run");
  if (program === undefined) return [];
  const scope = [
    ...["--user", "--scope", "--quiet", "--collect"],
    ...["-p", `MemoryMax=${MEMORY}`, "-p", "MemorySwapMax=0"],
  ];
  try {
    execFileSync(program, [...scope, "true"], {
      stdio: "ignore",
      timeout: 5000,
    });
    return [program, ...scope, "--"];
  } catch {
    return [];
  }
}

const logOf = (name: string) => join(HOME, `${name}.log`);

/**
 * What Dev has in place of the caches and temporary folders that the fence leaves open. Any program here can run commands
 * through it, also one whose sandbox keeps it from those. A socket put in /tmp later, as by tmux, is not there either.
 */
function ownPlaces(): string[] {
  const at = (path: string, name: string) => {
    const own = join(HOME, name);
    mkdirSync(own, { recursive: true, mode: 0o700 });
    return ["--bind", own, path];
  };
  return [
    ...caches().flatMap((path) =>
      at(path, join("caches", relative(homeNow(), path))),
    ),
    ...["/tmp", "/var/tmp"].flatMap((path) => at(path, "tmp")),
    ...[...NOTES.map((name) => join(homeNow(), name)), knownHosts()]
      .filter(existsSync)
      .flatMap((path) => ["--ro-bind", path, path]),
  ];
}

/** Starts one of the two inside the fence, and gives its group. */
function launch(
  name: string,
  limit: string[],
  cwd: string,
  program: string[],
): number {
  const [fence, inside] = fenced(process.execPath, program, {
    ...{ outlives: true, write: [HOME], open: [HOME] },
  });
  // Last, so that it goes over what the fence opens.
  inside.splice(inside.indexOf("--"), 0, ...ownPlaces());
  const [command = "", ...args] = [...limit, fence, ...inside];
  const own = Object.entries(process.env).filter(
    ([key]) => !/^(WORKSTATION_|WATCH_|npm_|NODE_OPTIONS$)/.test(key),
  );
  const log = openSync(logOf(name), "w", 0o600);
  const child = spawn(command, args, {
    cwd,
    detached: true,
    stdio: ["ignore", log, log],
    env: {
      ...Object.fromEntries(own),
      TMPDIR: "/tmp",
      WORKSTATION_HOME: HOME,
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

async function start(tree: string): Promise<void> {
  if (!existsSync(join(tree, "apps/core/src/main.ts")))
    throw new Error(`No Workstation checkout at ${tree}.`);
  await stop();
  for (const port of [CORE_PORT, PAGE_PORT])
    if (!(await free(port)))
      throw new Error(`Another program has port ${port}. Stop it first.`);
  guard(
    guardedOf(machine, await resolveDataFolder(machine, dataUserHome(machine))),
  );
  const fence = await openFence();
  // Without it the code in development could change the installed Workstation's data.
  if (!fence.on) throw new Error(`The fence does not work here: ${fence.why}.`);
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  rmSync(join(HOME, "tmp"), { recursive: true, force: true });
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
    await stop();
    // Go makes what it keeps read-only, and then it could not be deleted.
    if (existsSync(HOME)) execFileSync("chmod", ["-R", "u+w", HOME]);
    rmSync(HOME, { recursive: true, force: true });
    if (tree !== undefined) await start(tree);
    console.log(
      `Deleted ${short(HOME)}.${tree === undefined ? "" : `\n${said(tree)}`}`,
    );
  } else if (action === "status") {
    const note = running();
    console.log(
      note === undefined ? "Workstation Dev is not running." : said(note.tree),
    );
  } else throw new Error("Use start, stop, reset or status.");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
