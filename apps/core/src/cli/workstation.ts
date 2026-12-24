// The command `workstation` (storage/app.ts): the one way in to everything Workstation is made of. It is part of the
// package Core is in, and needs no running Core for what starts, stops, tells or goes back. Its words are what the
// owner reads: few, and what to do next. With `--json` each line is an object, for a program: docs/designs/parts.md.

import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { COPY_GETS, PROTOCOL_VERSION } from "@workstation/protocol";
import { systemProgram } from "../fence/system-programs.ts";
import { isApp, pageOf, startApp } from "../lifecycle/app.ts";
import { loginLink, tellWeb } from "../lifecycle/client.ts";
import {
  addresses,
  closeDesktop,
  desktopDownload,
  homeAt,
  installDesktop,
  installedDesktop,
  openDesktop,
  removeDesktop,
  runningDesktop,
} from "../lifecycle/desktop.ts";
import { trialOf } from "../lifecycle/left.ts";
import { lockHeld } from "../lifecycle/lock.ts";
import { memoryOf } from "../lifecycle/memory.ts";
import { type Channel, channelOf, keepChannel } from "../lifecycle/releases.ts";
import { type Running, runningCore, stopCore } from "../lifecycle/swap.ts";
import {
  type AppAbout,
  appAt,
  CODE,
  packageIn,
  readJson,
  versionAt,
} from "../storage/app.ts";
import { resolveHome } from "../storage/home.ts";
import { keepWeb, webIsOn } from "../storage/web-switch.ts";

const HELP = `workstation                  what is installed, what runs, and its memory
workstation start            start it in the background
workstation stop             stop it, once running answers have ended
workstation restart
workstation open             open it in the browser, signed in
workstation login            print a link to sign in with
workstation web on | off     the browser version; Workstation works on without it
workstation desktop open | close | install | remove
workstation chat ["message"] talk with Athena here
workstation update           bring all that is installed to the newest version
workstation channel [stable | beta]    which versions you get
workstation back [--data]    the version from before, and the data from then
workstation backup
workstation restore <file>
workstation uninstall        your data stays`;

/** Only where Workstation was installed from its source: nobody else has versions to switch between. */
const DEV_HELP = `workstation try [branch]     try a version, with a way back; without one, what is checked out
workstation keep             keep the version you try
workstation back             leave it
workstation channel source   get updates from the code, built here, not as releases
workstation update <commit>  move to one commit or branch
workstation preview [folder] try a change to its page beside it; --core for a whole copy
workstation preview stop`;

const args = process.argv.slice(2);
/** Whether `--name` is there; takes it out. */
const flag = (name: string): boolean => {
  const at = args.indexOf(`--${name}`);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
};
/** What `--name=value` or `--name value` says; takes it out. */
const option = (name: string): string | undefined => {
  const at = args.findIndex(
    (arg) => arg === `--${name}` || arg.startsWith(`--${name}=`),
  );
  if (at < 0) return undefined;
  const [taken = ""] = args.splice(at, 1);
  return taken.includes("=")
    ? taken.slice(taken.indexOf("=") + 1)
    : args.splice(at, 1)[0];
};
const chats = args[0] === "chat";
const json = !chats && flag("json");
const yes = !chats && flag("yes");
const whole = !chats && flag("core");
/** For opening: the page in the app, which Workstation, and for `login` who signs in. */
const [route, address, kind] = chats
  ? []
  : ["route", "address", "for"].map(option);
const [command = "status", ...rest] = args;
const home = resolveHome();
const app = appAt(home.app);
const fromSource = readJson<AppAbout>(app.about) !== undefined;
const core = runningCore(home);

/** Says how it went: the text for the owner, or what a program needs. */
const say = (text: string, about: object = {}) =>
  console.log(json ? JSON.stringify({ ok: true, ...about }) : text);
const fail = (why: string) => {
  if (json) console.log(JSON.stringify({ ok: false, error: why }));
  else console.error(why);
  process.exitCode = 1;
};
/** What takes long enough that silence would look like a stop. */
const TAKES: Record<string, string> = {
  packages: "Getting what it is built from…",
  pack: "Putting it together…",
  download: "Downloading…",
  unpack: "Unpacking…",
};
let told: string | undefined;
const report = (step: string, done?: number, total?: number) => {
  if (json) return console.log(JSON.stringify({ step, done, total }));
  const part = done !== undefined && total ? done / total : undefined;
  // A quarter at a time, as a line, so that it reads the same in a file.
  const line =
    TAKES[step] && part
      ? `${TAKES[step]} ${Math.floor(part * 4) * 25}%`
      : TAKES[step];
  if (line === undefined || line === told) return;
  told = line;
  console.log(line);
};
/** The arguments of another command, which reads them itself. */
const pass = (...theirs: string[]) => {
  process.argv.splice(2, process.argv.length, ...theirs);
};
const short = (path: string) => path.replace(homedir(), "~");
const why = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The Core that runs from somewhere else is not this command's to stop or replace. */
const elsewhere = (running: Running | undefined): boolean => {
  if (running === undefined || isApp(running, home)) return false;
  fail(`Workstation runs from ${short(running.cwd)}. Stop it there first.`);
  return true;
};

async function start(env = process.env): Promise<boolean> {
  const running = runningCore(home);
  if (elsewhere(running)) return false;
  if (running !== undefined) return true;
  // It stopped Core and starts it again itself: in between, this would start the version it leaves.
  if (lockHeld(join(home.core, "update.lock"))) {
    fail("An update is running. Start Workstation when it is done.");
    return false;
  }
  if (versionAt(app, "current") === undefined) {
    fail("Workstation is not installed.");
    return false;
  }
  report("start");
  const problem = await startApp(home, env);
  if (problem === undefined) return true;
  fail(
    `${problem}\nLog: ${short(home.logs)}/core-restart.log\nThe version from before: workstation back`,
  );
  return false;
}

const started = () => {
  const on = webIsOn(home.root);
  say(
    on
      ? `Workstation runs: ${pageOf()}`
      : "Workstation runs. The browser version is off: workstation web on",
    { core: runningCore(home)?.url, web: on, page: on ? pageOf() : undefined },
  );
};

/** Shows a page in the owner's browser; false without one. */
const show = (url: string): boolean => {
  const program = systemProgram("xdg-open");
  if (program === undefined) return false;
  spawn(program, [url], { detached: true, stdio: "ignore" }).unref();
  return true;
};

async function ask(question: string): Promise<boolean> {
  if (yes) return true;
  if (!process.stdin.isTTY || json) {
    fail(`${question} Say so with --yes.`);
    return false;
  }
  const line = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const said = await line.question(`${question} [y/N] `);
  line.close();
  return /^y(es)?$/i.test(said.trim());
}

function status(): void {
  const now = versionAt(app, "current");
  const before = versionAt(app, "previous");
  const trial = trialOf(app) !== undefined;
  const desktop = installedDesktop(home);
  const window = runningDesktop(home);
  const web = webIsOn(home.root);
  const memory = core && memoryOf(core.pid);
  const windowMemory = window && memoryOf(window);
  const seen = {
    protocol: PROTOCOL_VERSION,
    core: {
      installed: now?.version,
      commit: now?.commit,
      trial,
      running: core !== undefined,
      ...(core && { pid: core.pid, url: core.url, from: core.cwd, memory }),
    },
    web: { on: web, ...(web && core && { url: pageOf(core.env) }) },
    desktop: {
      installed: desktop?.version,
      protocol: desktop?.protocol,
      available: desktopDownload(home)?.version,
      running: window !== undefined,
      ...(window && { pid: window, memory: windowMemory }),
    },
    addresses: addresses(home).map(({ url }) => url),
  };
  const row = (name: string, state: string, used?: number, note = "") =>
    `${name.padEnd(9)}${state.padEnd(15)}${(used === undefined ? "" : `${used} MB`).padEnd(9)}${note}`.trimEnd();
  const label = (version: NonNullable<typeof now>) =>
    `${version.version} ${version.commit.slice(0, 7)}`;
  say(
    [
      row(
        "Core",
        core === undefined
          ? now === undefined
            ? "not installed"
            : "stopped"
          : "running",
        memory,
        core !== undefined && !isApp(core, home)
          ? `from ${short(core.cwd)}`
          : now && label(now),
      ),
      row(
        "Web",
        web ? "on" : "off",
        undefined,
        web && core ? pageOf(core.env) : "",
      ),
      row(
        "Desktop",
        window !== undefined
          ? "open"
          : desktop === undefined
            ? "not installed"
            : "closed",
        windowMemory,
        // What follows a + tells builds of one version apart.
        desktop?.version.replace(/\+.*/, ""),
      ),
      ...(before === undefined ? [] : [`\nBefore: ${label(before)}`]),
      ...(trial ? ["On trial: workstation keep, or workstation back"] : []),
    ].join("\n"),
    seen,
  );
}

/** What agents run can read the app and change none of it: said in words before anything is tried. */
function mayMove(): boolean {
  try {
    accessSync(app.root, constants.W_OK);
    return true;
  } catch {
    fail(
      versionAt(app, "current") === undefined
        ? "Workstation is not installed."
        : "Only the owner can do this, in a terminal of their own or in Workstation.",
    );
    return false;
  }
}

const count = (many: number, what: string) =>
  `${many} ${what}${many === 1 ? "" : "s"}`;

/** Says what a trial would bring and asks; the commit, once the owner said yes. */
async function askToTry(want?: string): Promise<string | undefined> {
  const { planTrial, trialText } = await import("../lifecycle/trial.ts");
  const plan = await planTrial(home, want);
  return (await ask(`${trialText(plan)}\nTry it?`)) ? plan.commit : undefined;
}

/** Says what going back from a trial costs and asks. Without a trial there is nothing to ask. */
async function askToGoBack(withData: boolean): Promise<boolean> {
  const { asideText, wayBack } = await import("../lifecycle/trial.ts");
  const way = await wayBack(home);
  if (way === undefined) return true;
  return ask(
    `${asideText({ ...way, data: way.data || withData })}\nGo back to ${way.to.slice(0, 7)}?`,
  );
}

/** What the installer may choose besides Core. None of it changes what is there when Workstation was here before. */
async function install(): Promise<void> {
  const web = flag("web");
  const beta = flag("beta");
  const withDesktop = flag("desktop");
  const later = flag("no-start");
  const wanted = rest.find((arg) => !arg.startsWith("--"));
  const isNew = !existsSync(home.core);
  const { installPackage, update } = await import("../lifecycle/update.ts");
  const outcome =
    packageIn(CODE) === undefined
      ? await update(home, wanted, CODE, report)
      : await installPackage(home, CODE, report);
  if (!outcome.ok) return fail(outcome.detail);
  // One who gets it as a package has a desktop app; whoever builds it here uses the browser too.
  if (packageIn(CODE) !== undefined && (isNew || web)) keepWeb(home.root, web);
  if (beta) await keepChannel(home, "beta");
  const running = runningCore(home);
  if (running !== undefined && !isApp(running, home))
    return say(outcome.detail, { detail: outcome.detail });
  if (withDesktop && !(await getDesktop())) return;
  if (later)
    return say("Workstation is installed. Start it: workstation start");
  if (await start()) started();
}

const CHANNELS: Record<Channel, string> = {
  stable: "Stable: you get the versions that proved themselves.",
  beta: "Beta: you get every change once it is in, often several a day.",
  source:
    "From the code: every change once it is in the main branch, built on this computer.",
};

async function channel(to: string | undefined): Promise<void> {
  if (to !== undefined) {
    if (to !== "stable" && to !== "beta" && !(to === "source" && fromSource))
      return fail(`Say stable${fromSource ? ", beta or source" : " or beta"}.`);
    if (!mayMove()) return;
    await keepChannel(home, to);
  }
  const now = channelOf(home);
  say(CHANNELS[now], { channel: now });
}

/** Asks before the desktop app is fetched; false also when there is none. */
async function askForDesktop(first = ""): Promise<boolean> {
  const { ELECTRON_MB, mustBuildDesktop } = await import(
    "../lifecycle/desktop-build.ts"
  );
  const building = mustBuildDesktop(home);
  if (!building && desktopDownload(home) === undefined) {
    fail(`${first} There is none to download yet.`.trim());
    return false;
  }
  return ask(
    `${first} ${building ? `Build it here? It downloads about ${ELECTRON_MB} MB once.` : "Download it?"}`.trim(),
  );
}

async function getDesktop(): Promise<boolean> {
  const { buildDesktop, mustBuildDesktop } = await import(
    "../lifecycle/desktop-build.ts"
  );
  if (mustBuildDesktop(home)) {
    if (!json) say("Building it. The first time takes some minutes.");
    await buildDesktop(home, report);
  }
  const from = desktopDownload(home);
  if (from === undefined) {
    fail("There is no desktop app to download yet.");
    return false;
  }
  const part = await installDesktop(home, from, report);
  say(`The desktop app ${part.version} is installed.`, {
    version: part.version,
  });
  return true;
}

async function desktop(what = "open"): Promise<void> {
  switch (what) {
    case "open": {
      const page = route ?? rest[1];
      if (installedDesktop(home) === undefined) {
        if (!(await askForDesktop("No desktop app found."))) return;
        if (!(await getDesktop())) return;
      }
      await openDesktop(home, {
        ...(page === undefined ? {} : { route: page }),
        ...(address === undefined ? {} : { address }),
      });
      return say("Opened.", { pid: runningDesktop(home) });
    }
    case "close": {
      const was = await closeDesktop(home);
      return say(was ? "Closed." : "The desktop app is not open.", { was });
    }
    case "install": {
      const here = installedDesktop(home);
      if (here !== undefined && here.version === desktopDownload(home)?.version)
        return say(`The desktop app ${here.version} is installed.`, {
          version: here.version,
        });
      if (await askForDesktop()) await getDesktop();
      return;
    }
    case "remove":
      if (installedDesktop(home) === undefined)
        return say("No desktop app is installed.");
      if (!(await ask("Remove the desktop app? What it kept stays."))) return;
      await removeDesktop(home);
      return say("Removed.");
    default:
      fail(`There is no desktop ${what}.\n${HELP}`);
  }
}

/** A command, or a way to use one, that is for developing Workstation. */
const forDevelopment = (): boolean =>
  ["try", "keep", "preview"].includes(command) ||
  (command === "update" && rest[0] !== undefined && !rest[0].startsWith("-"));

async function run(): Promise<void> {
  if (!fromSource && forDevelopment())
    return fail(
      command === "update"
        ? "Say only: workstation update"
        : `There is no ${command}.\n${HELP}`,
    );
  switch (command) {
    case "status":
      return status();
    case "start":
      if (await start()) started();
      return;
    case "stop":
      if (core === undefined) return say("Workstation is not running.");
      if (elsewhere(core)) return;
      if (!json) say("Stopping, once running answers have ended.");
      await stopCore(core);
      return say("Stopped.");
    case "open":
    case "login": {
      const at = address === undefined ? home : homeAt(home, address);
      // A program other than a browser signs in, whether the browser version is on or off.
      if (command === "login" && kind === "desktop") {
        const link = await loginLink(at, kind);
        return say(link, { url: link });
      }
      if (kind !== undefined) return fail(`There is no sign-in for ${kind}.`);
      if (!webIsOn(at.root))
        return fail("The browser version is off: workstation web on");
      if (command === "open" && at === home && !(await start())) return;
      const link = await loginLink(at);
      if (command === "open" && show(link)) return say("Opened.");
      return say(`Open this once, within 5 minutes:\n${link}`, { url: link });
    }
    case "web": {
      const [to] = rest;
      if (to !== undefined && to !== "on" && to !== "off")
        return fail("Say on or off.");
      if (to !== undefined) {
        keepWeb(home.root, to === "on");
        if (core !== undefined) await tellWeb(home);
      }
      const on = webIsOn(home.root);
      return say(
        on
          ? `The browser version is on${core === undefined ? "" : `: ${pageOf(core.env)}`}`
          : "The browser version is off. Workstation works on.",
        { on },
      );
    }
    case "desktop":
      return desktop(rest[0]);
    case "preview": {
      const { endPreviews, makePreview } = await import("./preview.ts");
      if (rest[0] === "stop") {
        const ended = await endPreviews();
        return say(ended === 0 ? "No preview is open." : "Ended.", { ended });
      }
      if (!whole && !webIsOn(home.root))
        return fail("The browser version is off: workstation web on");
      if (whole && !(await ask(`${COPY_GETS} Start it?`))) return;
      if (!json) say("Making it. The first time takes some minutes.");
      const link = await makePreview(rest[0], whole ? "core" : "page");
      if (!json && show(link)) return say("Opened.");
      return say(`Open this once, within 5 minutes:\n${link}`, { url: link });
    }
    case "install":
      return install();
    case "channel":
      return channel(rest[0]);
    case "try": {
      if (!mayMove() || elsewhere(core)) return;
      const commit = await askToTry(rest[0]);
      if (commit === undefined) return;
      pass(command, commit);
      if (json) process.argv.push("--json");
      return void (await import("./update.ts"));
    }
    case "back":
    case "keep":
    case "update":
      if (!mayMove()) return;
      if (command === "back" && !(await askToGoBack(rest.includes("--data"))))
        return;
      pass(...(command === "update" ? [] : [command]), ...rest);
      if (json) process.argv.push("--json");
      return void (await import("./update.ts"));
    case "restart":
      if (core === undefined) return fail("Workstation is not running.");
      if (elsewhere(core)) return;
      await stopCore(core);
      if (await start(core.env)) started();
      return;
    case "backup":
      pass(...rest);
      return void (await import("./backup.ts"));
    case "restore":
      pass("--restore", ...rest);
      return void (await import("./backup.ts"));
    case "chat":
      pass(...rest);
      return void (await import("./chat.ts"));
    case "uninstall": {
      if (!(await ask("Remove Workstation? Your data stays."))) return;
      const { uninstall } = await import("../lifecycle/uninstall.ts");
      await uninstall(home);
      return say(
        `Removed. Your data stays in ~/Workstation and ${short(home.root)}.`,
      );
    }
    case "help":
    case "--help": {
      const help = fromSource && rest[0] === "dev" ? DEV_HELP : HELP;
      return say(help, { help });
    }
    default:
      return fail(`There is no ${command}.\n${HELP}`);
  }
}

await run().catch((error) => fail(why(error)));
