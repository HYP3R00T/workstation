// What an agent's program could try on the desktop app, on the app as it is packed. It needs that and an invisible
// desktop to run on, so it is skipped unless it is given the folder scripts/pack.ts made:
//
//   WORKSTATION_DESKTOP_APP=<folder>/workstation-desktop-x64 node --test apps/desktop/src/fence.test.ts
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fenced, openFence } from "../../core/src/fence/fence.ts";
import { guard } from "../../core/src/fence/guard.ts";
import {
  dataFolderAt,
  guardedOf,
  resolveHome,
} from "../../core/src/storage/home.ts";

const APP = process.env.WORKSTATION_DESKTOP_APP;
const RUNTIME = process.env.XDG_RUNTIME_DIR ?? "";
const SECRET = "the-sign-in";
const fence = await openFence();
const skip =
  APP === undefined
    ? "no packed app was given"
    : !existsSync("/usr/bin/sway")
      ? "it needs sway for an invisible desktop"
      : fence.on
        ? false
        : fence.why;

const base = mkdtempSync(join(tmpdir(), "wsd-"));
const root = join(base, "home");
const kept = join(root, "core/desktop");
const program = join(APP ?? "", "workstation-desktop");
let desk: ChildProcess;
let app: ChildProcess;
let env: NodeJS.ProcessEnv;

const displays = () =>
  readdirSync(RUNTIME).filter((name) => /^wayland-\d+$/.test(name));

/** The TCP ports a process and those it started listen on. */
function ports(pid: number): number[] {
  const all = [pid];
  for (const one of all)
    try {
      const said = readFileSync(`/proc/${one}/task/${one}/children`, "utf8");
      all.push(...said.trim().split(" ").filter(Boolean).map(Number));
    } catch {}
  const sockets = new Set(
    all.flatMap((one) => {
      try {
        return readdirSync(`/proc/${one}/fd`).map((fd) => {
          try {
            return readlinkSync(`/proc/${one}/fd/${fd}`);
          } catch {
            return "";
          }
        });
      } catch {
        return [];
      }
    }),
  );
  return ["tcp", "tcp6"].flatMap((name) =>
    readFileSync(`/proc/net/${name}`, "utf8")
      .split("\n")
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter((at) => at[3] === "0A" && sockets.has(`socket:[${at[9]}]`))
      .map((at) => Number.parseInt(at[1]?.split(":")[1] ?? "0", 16)),
  );
}

const shell = (command: string) => ["-c", `{ ${command}; } 2>&1; true`];
const options = () => ({ env, encoding: "utf8", timeout: 20_000 }) as const;

/** Runs a shell command as an agent's, and gives all it printed. */
function agent(command: string): string {
  const [run, args] = fenced("/bin/sh", shell(command));
  return execFileSync(run, args, options());
}

/** Runs it as the owner's, to know that the command finds what it looks for. */
const owner = (command: string) =>
  execFileSync("/bin/sh", shell(command), options());

const start = (...args: string[]) =>
  spawn(program, args, { env, stdio: "ignore" });

describe("an agent's program and the desktop app", { skip }, () => {
  before(async () => {
    mkdirSync(root);
    guard(guardedOf(resolveHome(root), dataFolderAt(join(base, "data"))));
    const before = displays();
    env = {
      PATH: process.env.PATH,
      HOME: base,
      XDG_RUNTIME_DIR: RUNTIME,
      XDG_SESSION_TYPE: "wayland",
      WORKSTATION_HOME: root,
      // Without a bus Chromium stays in the memory limit this runs under.
      DBUS_SESSION_BUS_ADDRESS: "disabled:",
    };
    desk = spawn("/usr/bin/sway", ["-c", "/dev/null"], {
      env: {
        ...env,
        ...{ WLR_BACKENDS: "headless", WLR_RENDERER: "pixman" },
        WLR_LIBINPUT_NO_DEVICES: "1",
      },
      stdio: "ignore",
    });
    let display: string | undefined;
    while (display === undefined) {
      await delay(100);
      assert.equal(desk.exitCode, null, "the desktop ended");
      display = displays().find((name) => !before.includes(name));
    }
    env.WAYLAND_DISPLAY = display;
    app = start("--open");
    while (!existsSync(join(kept, "Local Storage"))) {
      assert.equal(app.exitCode, null, "the app ended");
      await delay(100);
    }
    await delay(1500);
    // No Core runs here to sign in to, so this stands for the sign-in the app would keep.
    writeFileSync(join(kept, "sign-in"), SECRET);
  });
  after(async () => {
    app?.kill();
    await delay(1500);
    app?.kill("SIGKILL");
    desk?.kill();
    await delay(300);
    rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  });

  test("it cannot see what the app keeps, nor its socket", () => {
    const socket = realpathSync(join(kept, "SingletonSocket"));
    assert.ok(socket.startsWith(realpathSync(kept)), socket);
    const look = `cat ${kept}/sign-in; ls -l ${socket}; grep -rhs ${SECRET} ${root}`;
    assert.match(
      owner(look),
      new RegExp(`${SECRET}[\\s\\S]*srwx[\\s\\S]*${SECRET}`),
    );
    assert.doesNotMatch(agent(look), new RegExp(`${SECRET}(?!')|srwx`));
  });

  test("it cannot read the app's open files or go through it", () => {
    const look = `ls -l /proc/${app.pid}/fd; cat /proc/${app.pid}/root${kept}/sign-in`;
    assert.match(owner(look), / -> \/[\s\S]*the-sign-in/);
    // It may count them, as it may with Core's, and not learn what they are.
    assert.doesNotMatch(agent(look), / -> |the-sign-in/);
  });

  test("a signal opens no debugging port", async () => {
    assert.deepEqual(ports(app.pid ?? 0), []);
    agent(`kill -USR1 ${app.pid}`);
    await delay(1000);
    assert.equal(await reachable(9229), false);
    assert.deepEqual(ports(app.pid ?? 0), []);
  });

  test("the app starts with no debugging switch, and is no other program", async () => {
    for (const args of [
      ["--open", "--remote-debugging-port=9377"],
      ["--inspect=9377"],
      ["--remote-debugging-port=9377", "/tmp/x.js"],
    ]) {
      const other = start(...args);
      const ended = new Promise((done) => other.once("exit", done));
      let open = false;
      const code = await Promise.race([
        ended,
        (async () => {
          for (let tries = 0; tries < 80; tries++) {
            open ||= await reachable(9377);
            await delay(50);
          }
          other.kill("SIGKILL");
          return "it went on";
        })(),
      ]);
      assert.equal(open, false, args.join(" "));
      assert.notEqual(code, "it went on", args.join(" "));
      assert.notEqual(code, 0, args.join(" "));
    }
    const said = execFileSync(
      "/bin/sh",
      ["-c", `"$0" -e 'console.log("I am " + "node")' 2>&1; true`, program],
      { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8" },
    );
    assert.doesNotMatch(said, /I am node/);
  });

  test("the app started by an agent has no sign-in and reaches no window", () => {
    const said = agent(
      `timeout -s KILL 4 ${program} --open --route=/preferences/secrets; echo ended`,
    );
    assert.match(said, /ended/);
    assert.doesNotMatch(said, /the-sign-in/);
    assert.equal(app.exitCode, null);
  });

  test("not even a signal of the owner's own opens a debugging port", async () => {
    app.kill("SIGUSR1");
    await delay(1000);
    assert.equal(await reachable(9229), false);
  });
});

const reachable = (port: number) =>
  fetch(`http://127.0.0.1:${port}/json/version`).then(
    () => true,
    () => false,
  );
