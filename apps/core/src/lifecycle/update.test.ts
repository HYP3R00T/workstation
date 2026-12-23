// Moving the live copy, with a small stand-in for Workstation: what is built, what is tried, and the way back.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fenced, openFence } from "../fence/fence.ts";
import { resolveHome } from "../storage/home.ts";
import { liveAt, versionIn } from "../storage/live.ts";
import { runningCore, stopCore } from "./swap.ts";
import { currentVersion, startLive, update } from "./update.ts";

const state = await openFence();
const skip = state.on ? false : state.why;

const base = mkdtempSync(join(tmpdir(), "ws-live-"));
const repo = join(base, "repo");
const home = resolveHome(join(base, "machine"));
const live = liveAt(home.live);
const data = join(base, "data");
const notes = join(data, "notes");

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
    { encoding: "utf8" },
  ).trim();

/** A Core of a few lines: the page, a sign-in, the workspace, and a note of each start in the owner's folder. */
const CORE = (name: string) => `
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
const NAME = ${JSON.stringify(name)};
const trial = process.argv.includes("--port");
const port = Number(trial ? process.argv.at(-1) : process.env.WORKSTATION_CORE_PORT);
if (NAME === "no-trial" && trial) process.exit(3);
const core = join(process.env.WORKSTATION_HOME, "core");
mkdirSync(core, { recursive: true });
writeFileSync(join(core, "token"), "t");
const data = process.env.WORKSTATION_DATA ?? join(process.env.WORKSTATION_HOME, "data");
mkdirSync(data, { recursive: true });
appendFileSync(join(data, "notes"), NAME + "\\n");
if (NAME === "no-start" && !trial) process.exit(3);
const dist = new URL("../../web/dist/", import.meta.url);
const server = () => createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/") return res.end(readFileSync(new URL("index.html", dist)));
  if (path === "/api/login-links") return res.end(JSON.stringify({ url: "http://127.0.0.1:" + port + "/login" }));
  if (path === "/login") return res.writeHead(303, { "set-cookie": "s=1" }).end();
  if (path === "/api/workspace") return req.headers.cookie ? res.end('{"conversations":[]}') : res.writeHead(401).end("{}");
  try { res.end(readFileSync(new URL("." + path, dist))); } catch { res.writeHead(404).end("{}"); }
});
server().listen(port, "127.0.0.1", () => {
  if (!trial) server().listen(Number(process.env.WORKSTATION_WEB_PORT), "127.0.0.1");
  writeFileSync(process.env.RUNNING_FILE ?? join(core, "none"), JSON.stringify({ pid: process.pid, url: "http://127.0.0.1:" + port }));
});
process.on("SIGTERM", () => process.exit(0));
`;

/** Commits a version of it; its page says \`name\`. */
function commit(name: string, build = "mkdir -p dist && cp page/* dist/") {
  const put = (path: string, text: string) => {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  put("package.json", '{"name":"w","private":true}');
  put("pnpm-workspace.yaml", "packages:\n  - apps/*\n");
  put(
    "pnpm-lock.yaml",
    "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n\n  apps/core: {}\n\n  apps/web: {}\n",
  );
  put("apps/core/package.json", '{"name":"@workstation/core","type":"module"}');
  put("apps/core/src/main.ts", CORE(name));
  put(
    "apps/web/package.json",
    JSON.stringify({ name: "@workstation/web", scripts: { build } }),
  );
  put("apps/web/page/index.html", '<script src="/app.js"></script>');
  put("apps/web/page/app.js", `"${name}"`);
  git("add", "-A");
  git("commit", "-q", "-m", name);
  return git("rev-parse", "HEAD");
}

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

const stop = async () => {
  const core = runningCore(home);
  if (core !== undefined) await stopCore(core);
};

const kept = { ...process.env };
let one = "";

describe("the live copy", { skip }, () => {
  before(async () => {
    mkdirSync(repo);
    git("init", "-q", "-b", "dev");
    one = commit("one");
    Object.assign(process.env, {
      WORKSTATION_DATA: data,
      WORKSTATION_CORE_PORT: String(await freePort()),
      WORKSTATION_WEB_PORT: String(await freePort()),
      RUNNING_FILE: home.running,
    });
  });
  after(async () => {
    await stop();
    process.env = kept;
    rmSync(base, { recursive: true, force: true });
  });

  test("is made ready without a running Core, and starts", async () => {
    const made = await update(home, undefined, repo);
    assert.equal(made.ok, true, made.detail);
    assert.match(made.detail, /workstation start/);
    assert.equal(versionIn(currentVersion(live) ?? "")?.commit, one);
    // The try left nothing in the owner's folder.
    assert.equal(existsSync(notes), false);
    assert.equal(await startLive(home), undefined);
    assert.equal(readFileSync(notes, "utf8"), "one\n");
  });

  test("goes to a newer commit, and back when asked", async () => {
    const two = commit("two");
    const moved = await update(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(versionIn(currentVersion(live) ?? "")?.commit, two);
    assert.equal(readFileSync(notes, "utf8"), "one\ntwo\n");
    assert.match((await update(home)).detail, /up to date/);

    const back = await update(home, "back");
    assert.equal(back.ok, true, back.detail);
    assert.equal(versionIn(currentVersion(live) ?? "")?.commit, one);
    assert.equal(readFileSync(notes, "utf8"), "one\ntwo\none\n");
  });

  test("stays as it is when a version cannot be built or does not start", async () => {
    const pid = runningCore(home)?.pid;
    for (const [name, build] of [
      ["no-build", "exit 1"],
      ["no-trial", undefined],
    ] as const) {
      commit(name, build);
      const failed = await update(home);
      assert.equal(failed.ok, false);
      assert.match(failed.detail, /nothing changed/);
    }
    assert.equal(versionIn(currentVersion(live) ?? "")?.commit, one);
    assert.equal(runningCore(home)?.pid, pid);
  });

  test("goes back by itself, with the data, when a version does not run", async () => {
    commit("no-start");
    const was = readFileSync(notes, "utf8");
    const failed = await update(home);
    assert.equal(failed.ok, false);
    assert.equal(failed.reverted, true, failed.detail);
    assert.match(failed.detail, /from before runs again.*is in/);
    assert.equal(versionIn(currentVersion(live) ?? "")?.commit, one);
    assert.equal(readFileSync(notes, "utf8"), `${was}one\n`);
  });

  test("cannot be changed by what agents run", async () => {
    const at = currentVersion(live) ?? "";
    for (const command of [
      `echo x >> ${live.launcher}`,
      `echo x >> ${live.node}`,
      `echo x >> ${live.pnpm}`,
      `echo x >> ${at}/apps/core/src/main.ts`,
      `echo x > ${at}/new`,
      `echo x > ${live.store}/new`,
      `echo x > ${live.repository}/config`,
      `chmod 777 ${live.launcher}`,
      `ln -sfn ${repo} ${live.current}`,
      `mv ${live.root} ${live.root}-moved`,
      `rm -r ${live.root}`,
      `umount ${live.root}`,
      `mount --bind ${repo} ${live.root}`,
    ])
      assert.throws(
        () =>
          execFileSync(...fenced("sh", ["-c", command]), { stdio: "ignore" }),
        command,
      );
    assert.equal(versionIn(currentVersion(live) ?? "")?.commit, one);
  });

  test("a build reaches only its own version", async () => {
    const held = [live.launcher, join(currentVersion(live) ?? "", "x"), notes];
    commit(
      "reaching",
      `mkdir -p dist && cp page/* dist/; ${held.map((path) => `echo planted >> ${path}`).join("; ")}; true`,
    );
    const outcome = await update(home);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.doesNotMatch(readFileSync(live.launcher, "utf8"), /planted/);
    assert.equal(existsSync(join(live.versions, one.slice(0, 12), "x")), false);
  });
});
