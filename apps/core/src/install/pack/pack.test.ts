// The package as a computer without the source gets it: made, installed with its own command, and used through that
// alone, also when a version is broken. And Core at rest stays small.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import {
  appendFileSync,
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { CODE, type Download } from "../../base/storage/app.ts";
import { downloadOf } from "../../base/storage/download.ts";
import { openFence } from "../../safety/fence/fence.ts";
import { freePort } from "../../testing/ports.ts";
import { copyFolder } from "../../testing/stand-in-app.ts";
import { pack } from "./pack.ts";

/** What Core may hold when nothing happens, in MB. More of it means that something is loaded before it is needed. */
const MOST_AT_REST = 120;

const base = mkdtempSync(join(tmpdir(), "ws-pack-"));
const made = join(base, "made");
const home = join(base, "home");
const fence = await openFence();
const skip = !fence.on;

let env: Record<string, string>;
let page: string;
let program = join(made, "bin/workstation");

type Said = {
  ok: boolean;
  error?: string;
  detail?: string;
  url?: string;
  core?: {
    running: boolean;
    commit?: string;
    pid?: number;
    url?: string;
    memory?: number;
  };
  web?: { on: boolean };
  desktop?: { installed?: string; running: boolean; pid?: number };
};
/** Runs the command and gives the last thing it said. */
const command = (...args: string[]) =>
  new Promise<Said>((done, fail) => {
    execFile(
      program,
      [...args, "--json"],
      { env, timeout: 120_000 },
      (error, stdout, stderr) => {
        const last = stdout.trim().split("\n").at(-1);
        if (last?.startsWith("{")) done(JSON.parse(last) as Said);
        else
          fail(
            new Error(`${args.join(" ")}: ${stdout}${stderr}`, {
              cause: error,
            }),
          );
      },
    );
  });
const core = async () => (await command("status")).core;
const reachable = (url: string) =>
  fetch(url).then(
    ({ status }) => status,
    () => undefined,
  );

/** Another version of the package, whose commit is `commit`, with `code` before its Core's own. */
function another(commit: string, code = ""): string {
  const folder = join(base, commit);
  copyFolder(made, folder);
  const about = join(folder, "package.json");
  writeFileSync(
    about,
    JSON.stringify({ ...JSON.parse(readFileSync(about, "utf8")), commit }),
  );
  const main = join(folder, "core/main.js");
  if (code !== "")
    writeFileSync(main, `${code}\n${readFileSync(main, "utf8")}`);
  return join(folder, "bin/workstation");
}

beforeAll(async () => {
  if (skip) return;
  const web = join(base, "page");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(
    join(web, "index.html"),
    '<script type="module" src="/assets/page.js"></script>',
  );
  writeFileSync(join(web, "assets/page.js"), "document.title;");
  await pack(CODE, made, { commit: "a".repeat(40), subject: "One" }, web);
  const webPort = await freePort();
  page = `http://127.0.0.1:${webPort}`;
  env = {
    PATH: process.env.PATH ?? "",
    HOME: join(base, "user"),
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR ?? "",
    TMPDIR: base,
    WORKSTATION_HOME: home,
    WORKSTATION_CORE_PORT: String(await freePort()),
    WORKSTATION_WEB_PORT: String(webPort),
    WORKSTATION_SCRIPTED: "1",
  };
  mkdirSync(env.HOME ?? "");
});
afterAll(async () => {
  if (existsSync(join(home, "app"))) await command("stop").catch(() => {});
  rmSync(base, { recursive: true, force: true });
});

test("it has every skill that ships with Workstation", { skip }, () => {
  const skills = readdirSync(join(CODE, "skills"));
  assert.ok(skills.includes("workstation"));
  for (const name of skills)
    assert.ok(existsSync(join(made, "skills", name, "SKILL.md")), name);
});

test("the speech library and its compiled parts are all there", {
  skip,
}, () => {
  const library = join(made, "node_modules/transcribe-cpp/dist/index.js");
  const said = execFileSync(
    join(made, "bin/node"),
    [
      "--input-type=module",
      "-e",
      `import { getAvailableBackends } from ${JSON.stringify(library)};
console.log(getAvailableBackends().map(({ kind }) => kind).join());`,
    ],
    { encoding: "utf8" },
  );
  assert.match(said, /cpu/i);
  // The part for graphics cards, which loads only where there is a driver.
  const parts = readdirSync(join(made, "node_modules/@transcribe-cpp"), {
    recursive: true,
  });
  assert.ok(parts.some((part) => `${part}`.endsWith("libggml-vulkan.so")));
});

test("it installs from its own files alone and runs", { skip }, async () => {
  // A package leaves the browser version off, unless it is asked for.
  const said = await command("install", "--web");
  assert.equal(said.ok, true, said.error);
  program = join(home, "app/workstation");
  const now = await core();
  assert.equal(now?.running, true);
  assert.equal(now?.commit, "a".repeat(40));
  assert.equal(await reachable(page), 200);
});

test("Core at rest stays small", { skip }, async () => {
  const { pid } = (await core()) ?? {};
  const used = () =>
    Number(
      /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1],
    ) / 1024;
  let least = used();
  for (let tries = 0; least > MOST_AT_REST && tries < 30; tries++) {
    await delay(1000);
    least = Math.min(least, used());
  }
  assert.ok(least <= MOST_AT_REST, `${Math.round(least)} MB at rest`);
});

test("the browser version closes, and other programs still sign in", {
  skip,
}, async () => {
  assert.equal((await command("web", "off")).ok, true);
  assert.equal(await reachable(page), undefined);
  assert.match((await command("login")).error ?? "", /browser version is off/);
  const link = await command("login", "--for", "desktop");
  const signedIn = await fetch(link.url ?? "", { redirect: "manual" });
  const cookie = signedIn.headers.get("set-cookie")?.split(";")[0] ?? "";
  assert.notEqual(cookie, "");
  const url = (await core())?.url;
  const answer = await fetch(`${url}/api/workspace`, { headers: { cookie } });
  assert.equal(answer.status, 200);
  assert.equal((await command("web", "on")).web, undefined);
  assert.equal(await reachable(page), 200);
});

test("the desktop app opens, and closes also when it does not answer", {
  skip,
}, async () => {
  assert.match((await command("desktop")).error ?? "", /none to download/);
  const from = join(base, "desk");
  mkdirSync(join(from, "app"), { recursive: true });
  writeFileSync(
    join(from, "app/part.json"),
    JSON.stringify({
      ...{ name: "desktop", version: "9.9.9", protocol: PROTOCOL_VERSION },
      ...{ platform: process.platform, arch: process.arch, program: "run" },
    }),
  );
  cpSync(process.execPath, join(from, "app/node"), {
    mode: constants.COPYFILE_FICLONE,
  });
  writeFileSync(
    join(from, "app/run"),
    '#!/bin/sh\nhere=$(dirname "$(readlink -f "$0")")\nexec "$here/node" "$here/app.cjs"\n',
    { mode: 0o755 },
  );
  writeFileSync(
    join(from, "app/app.cjs"),
    `require("fs").writeFileSync(process.env.WORKSTATION_HOME + "/app/desktop/running.json",
  JSON.stringify({ pid: process.pid, version: "9.9.9" }));
process.on("SIGTERM", () => {});
setInterval(() => {}, 1000);`,
  );
  const file = join(base, "desk.tar.gz");
  execFileSync("tar", ["-C", from, "-czf", file, "app"]);
  const about = join(home, "app/current/package.json");
  const offer = (desktop: Download) =>
    writeFileSync(
      about,
      JSON.stringify({
        ...JSON.parse(readFileSync(about, "utf8")),
        desktop,
      }),
    );
  const meant = downloadOf(file);
  assert.equal(meant.version, "9.9.9");
  offer({ ...meant, sha256: "0".repeat(64) });
  assert.equal((await command("desktop", "install", "--yes")).ok, false);
  offer(meant);
  const got = await command("desktop", "install", "--yes");
  assert.equal(got.ok, true, got.error);
  const launcher = join(home, "app/workstation.desktop");
  assert.match(
    readFileSync(launcher, "utf8"),
    /^Exec=".*\/app\/workstation" desktop open$/m,
  );
  assert.equal((await command("desktop", "open")).ok, true);
  const { desktop } = await command("status");
  assert.equal(desktop?.running, true);
  assert.equal((await command("desktop", "close")).ok, true);
  assert.equal((await command("status")).desktop?.running, false);
  assert.equal((await command("desktop", "remove", "--yes")).ok, true);
  assert.equal(existsSync(launcher), false);
  assert.equal((await core())?.running, true);
});

test("a version that cannot run changes nothing", { skip }, async () => {
  const usual = program;
  program = another("b".repeat(40), "process.exit(1);");
  assert.equal((await command("install")).ok, false);
  // This one fails only on the owner's own data.
  program = another(
    "c".repeat(40),
    'if (!process.env.WORKSTATION_HOME.endsWith("trial")) process.exit(1);',
  );
  const said = await command("install");
  assert.match(said.error ?? "", /version from before runs again/);
  program = usual;
  assert.equal((await core())?.commit, "a".repeat(40));
});

test("it goes back also when Core is down", { skip }, async () => {
  const usual = program;
  program = another("d".repeat(40));
  assert.equal((await command("install")).ok, true);
  program = usual;
  const now = await core();
  assert.equal(now?.commit, "d".repeat(40));
  // The newest version's own command is broken too.
  for (const file of ["core/workstation.js", "core/main.js"])
    writeFileSync(join(home, "app/current", file), "process.exit(1);");
  process.kill(now?.pid ?? 0, "SIGKILL");
  await delay(500);
  const back = await command("back");
  assert.equal(back.ok, true, back.error);
  const again = await core();
  assert.equal(again?.commit, "a".repeat(40));
  assert.equal(again?.running, true);
});

test("it is taken away and the data stays", { skip }, async () => {
  appendFileSync(join(home, "mine"), "kept");
  assert.equal((await command("uninstall", "--yes")).ok, true);
  assert.equal(existsSync(join(home, "app")), false);
  assert.equal(readFileSync(join(home, "mine"), "utf8"), "kept");
  assert.equal(existsSync(join(home, "core")), true);
  assert.equal(await reachable(page), undefined);
});
