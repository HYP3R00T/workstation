// A small stand-in for Workstation, for the tests of installing it and moving it: a repository whose commits build in a
// moment, and a Core of a few lines. A commit's name says how its version behaves:
//
//   no-trial    does not start on an empty home       migrates    stores data in a way the others do not read
//   no-start    does not start on the owner's data
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appAt, versionAt } from "../base/storage/app.ts";
import { resolveHome } from "../base/storage/home.ts";
import { startApp } from "../install/lifecycle/app.ts";
import { allLeft, leftOf } from "../install/lifecycle/left.ts";
import { runningCore, stopCore } from "../install/lifecycle/swap.ts";
import { update } from "../install/lifecycle/update.ts";
import { freePort } from "./ports.ts";

/** A Core of a few lines: the page, a sign-in, the workspace, and a note of each start in the owner's folder. */
const CORE = (name: string) => `
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const layout = join(data, "workstation.json");
if (/migrates/.test(NAME)) writeFileSync(layout, '{"layout":9}');
else if (/9/.test(existsSync(layout) ? readFileSync(layout, "utf8") : "") && !trial) process.exit(3);
if (NAME === "no-start" && !trial) process.exit(3);
const dist = new URL("../web/", import.meta.url);
const server = () => createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/") return res.end(readFileSync(new URL("index.html", dist)));
  if (path === "/api/login-links") return res.end(JSON.stringify({ url: "http://127.0.0.1:" + port + "/login", expiresAt: 1 }));
  if (path === "/login") return res.writeHead(303, { "set-cookie": "s=1" }).end();
  if (path === "/api/workspace") return req.headers.cookie ? res.end('{"conversations":[]}') : res.writeHead(401).end("{}");
  try { res.end(readFileSync(new URL("." + path, dist))); } catch { res.writeHead(404).end("{}"); }
});
const listen = (at) => new Promise((done) => server().listen(at, "127.0.0.1", done));
await listen(port);
// Before it says that it runs, as Core does: who looks at once finds the page.
if (!trial) await listen(Number(process.env.WORKSTATION_WEB_PORT));
writeFileSync(process.env.RUNNING_FILE ?? join(core, "none"), JSON.stringify({ pid: process.pid, url: "http://127.0.0.1:" + port }));
process.on("SIGTERM", () => process.exit(0));
`;

/** Its packer: the same folder, with a Core of one file, and a link to Node, which is too large to copy for each version. */
const PACK = `
import { chmodSync, copyFileSync, cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [, , , to, commit, subject] = process.argv;
for (const part of ["bin", "core", "web"]) mkdirSync(join(to, part), { recursive: true });
symlinkSync(process.execPath, join(to, "bin/node"));
copyFileSync("apps/core/src/main.ts", join(to, "core/main.js"));
cpSync("apps/web/dist", join(to, "web"), { recursive: true });
writeFileSync(join(to, "bin/workstation"), '#!/bin/sh\\nhere=$(dirname "$(readlink -f "$0")")\\nshift\\nexec "$here/node" "$here/../core/main.js" "$@"\\n');
chmodSync(join(to, "bin/workstation"), 0o755);
writeFileSync(join(to, "package.json"), JSON.stringify({ type: "module", format: 1, version: "1.0.0", commit: commit.slice(9), subject: subject.slice(10), builtAt: new Date().toISOString() }));
`;

/** Its desktop app, packed the same way: a file that names its version. */
export const APP = (version: string) => `
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const to = process.argv[3];
mkdirSync(join(to, "app"), { recursive: true });
writeFileSync(join(to, "app/open"), "");
writeFileSync(join(to, "app/part.json"), JSON.stringify({ name: "desktop", version: "${version}", protocol: 1, platform: process.platform, arch: process.arch, program: "open" }));
execFileSync("tar", ["-C", to, "-czf", join(to, "app.tar.gz"), "app"]);
`;

/** Copies a folder; its bytes are shared where the disk can, unlike with cpSync. */
export const copyFolder = (from: string, to: string) =>
  execFileSync("cp", ["-a", "--reflink=auto", from, to]);

export function standIn(prefix: string) {
  const base = mkdtempSync(join(tmpdir(), prefix));
  const repo = join(base, "repo");
  const home = resolveHome(join(base, "machine"));
  const app = appAt(home.app);
  const data = join(base, "data");
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { encoding: "utf8" },
    ).trim();

  /** Commits a version of it; its page says \`name\`. */
  function commit(
    name: string,
    build = "mkdir -p dist && cp page/* dist/",
    desktop?: string,
  ) {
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
    put(
      "apps/core/package.json",
      '{"name":"@workstation/core","type":"module"}',
    );
    put("apps/core/src/main.ts", CORE(name));
    put("apps/core/src/cli/pack.ts", PACK);
    put(
      "apps/web/package.json",
      JSON.stringify({ name: "@workstation/web", scripts: { build } }),
    );
    put("apps/web/page/index.html", '<script src="/app.js"></script>');
    put("apps/web/page/app.js", `"${name}"`);
    if (desktop !== undefined) put("apps/desktop/scripts/pack.ts", desktop);
    git("add", "-A");
    git("commit", "-q", "-m", name);
    return git("rev-parse", "HEAD");
  }

  const stop = async () => {
    const core = runningCore(home);
    if (core !== undefined) await stopCore(core);
  };
  const kept = { ...process.env };
  /** Makes the repository, and leads what this process starts to homes and ports of its own. */
  const begin = async () => {
    mkdirSync(repo);
    git("init", "-q", "-b", "main");
    Object.assign(process.env, {
      WORKSTATION_DATA: data,
      WORKSTATION_CORE_PORT: String(await freePort()),
      WORKSTATION_WEB_PORT: String(await freePort()),
      RUNNING_FILE: home.running,
      // Its Core starts and stops in a moment, and most of a test would be waiting for the next look at it.
      WORKSTATION_LOOK_MS: "20",
    });
  };
  const at = (path: string) =>
    JSON.stringify(new URL(path, import.meta.url).href);
  return {
    ...{ base, repo, home, app, data, git, commit, stop },
    notes: join(data, "notes"),
    current: () => versionAt(app, "current")?.commit,
    earlier: () => versionAt(app, "previous")?.commit,
    lefts: () => allLeft(leftOf(app)).map(({ commit }) => commit),
    /** A program that moves the app, to be cut off. */
    moving: (code: string) =>
      `import { goBack, update } from ${at("../install/lifecycle/update.ts")};
       import { resolveHome } from ${at("../base/storage/home.ts")};
       const home = resolveHome(${JSON.stringify(home.root)});
       ${code}`,
    begin,
    /** Begins with a version that is installed and runs; gives its commit. */
    beginInstalled: async (): Promise<string> => {
      await begin();
      const one = commit("one");
      const made = await update(home, undefined, repo);
      assert.equal(made.ok, true, made.detail);
      assert.equal(await startApp(home), undefined);
      return one;
    },
    end: async () => {
      await stop();
      process.env = kept;
      rmSync(base, { recursive: true, force: true });
    },
  };
}
