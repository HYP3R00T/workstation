// Installing the app and moving it, with a small stand-in for Workstation: what is built, what is tried, and the way back.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fenced, openFence } from "../fence/fence.ts";
import { appAt, packageIn, readJson, versionAt } from "../storage/app.ts";
import { downloadOf } from "../storage/download.ts";
import { resolveHome } from "../storage/home.ts";
import { cutAt, everyCut } from "../testing/cut-off.ts";
import { point, startApp } from "./app.ts";
import { installDesktop, installedDesktop } from "./desktop.ts";
import { allLeft, finishSwitch, leftOf } from "./left.ts";
import { alive, runningCore, stopCore } from "./swap.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();
const skip = state.on ? false : state.why;

const base = mkdtempSync(join(tmpdir(), "ws-app-"));
const repo = join(base, "repo");
const home = resolveHome(join(base, "machine"));
const app = appAt(home.app);
const current = () => versionAt(app, "current")?.commit;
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
const dist = new URL("../web/", import.meta.url);
const server = () => createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/") return res.end(readFileSync(new URL("index.html", dist)));
  if (path === "/api/login-links") return res.end(JSON.stringify({ url: "http://127.0.0.1:" + port + "/login", expiresAt: 1 }));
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

/** Its packer: the same folder, with a Core of one file. */
const PACK = `
import { chmodSync, copyFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [, , , to, commit, subject] = process.argv;
for (const part of ["bin", "core", "web"]) mkdirSync(join(to, part), { recursive: true });
copyFileSync(process.execPath, join(to, "bin/node"));
copyFileSync("apps/core/src/main.ts", join(to, "core/main.js"));
cpSync("apps/web/dist", join(to, "web"), { recursive: true });
writeFileSync(join(to, "bin/workstation"), '#!/bin/sh\\nhere=$(dirname "$(readlink -f "$0")")\\nshift\\nexec "$here/node" "$here/../core/main.js" "$@"\\n');
chmodSync(join(to, "bin/workstation"), 0o755);
writeFileSync(join(to, "package.json"), JSON.stringify({ type: "module", format: 1, version: "1.0.0", commit: commit.slice(9), subject: subject.slice(10), builtAt: new Date().toISOString() }));
`;

/** Its desktop app, packed the same way: a file that names its version. */
const APP = (version: string) => `
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const to = process.argv[3];
mkdirSync(join(to, "app"), { recursive: true });
writeFileSync(join(to, "app/open"), "");
writeFileSync(join(to, "app/part.json"), JSON.stringify({ name: "desktop", version: "${version}", protocol: 1, platform: process.platform, arch: process.arch, program: "open" }));
execFileSync("tar", ["-C", to, "-czf", join(to, "app.tar.gz"), "app"]);
`;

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
  put("apps/core/package.json", '{"name":"@workstation/core","type":"module"}');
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

describe("the app", { skip }, () => {
  before(async () => {
    mkdirSync(repo);
    git("init", "-q", "-b", "main");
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
    assert.equal(current(), one);
    // The try left nothing in the owner's folder.
    assert.equal(existsSync(notes), false);
    assert.equal(await startApp(home), undefined);
    assert.equal(readFileSync(notes, "utf8"), "one\n");
  });

  test("goes to a newer commit, and back when asked", async () => {
    const two = commit("two");
    const moved = await update(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(current(), two);
    assert.equal(readFileSync(notes, "utf8"), "one\ntwo\n");
    assert.match((await update(home)).detail, /up to date/);

    const back = await goBack(home);
    assert.equal(back.ok, true, back.detail);
    assert.equal(current(), one);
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
    assert.equal(current(), one);
    assert.equal(runningCore(home)?.pid, pid);
  });

  test("goes back by itself, with the data, when a version does not run", async () => {
    commit("no-start");
    const was = readFileSync(notes, "utf8");
    const failed = await update(home);
    assert.equal(failed.ok, false);
    assert.equal(failed.reverted, true, failed.detail);
    assert.match(failed.detail, /from before runs again.*is in/);
    assert.equal(current(), one);
    assert.equal(readFileSync(notes, "utf8"), `${was}one\n`);
  });

  test("goes back with the data from then, also after going back and forth", async () => {
    const two = commit("two again");
    assert.equal((await update(home)).ok, true);
    const then = readFileSync(notes, "utf8").replace(/two again\n$/, "");
    commit("no-start");
    assert.equal((await update(home)).ok, false);
    assert.equal(current(), two);
    assert.equal((await goBack(home)).ok, true);
    assert.equal((await goBack(home)).ok, true);
    const back = await goBack(home, true);
    assert.equal(back.ok, true, back.detail);
    assert.equal(current(), one);
    assert.equal(readFileSync(notes, "utf8"), `${then}one\n`);
  });

  test("changes nothing when the backup from then is damaged", async () => {
    commit("three");
    assert.equal((await update(home)).ok, true);
    const pid = runningCore(home)?.pid;
    const now = current();
    const { backup } = JSON.parse(
      readFileSync(join(app.root, "left.json"), "utf8"),
    ) as { backup: string };
    writeFileSync(backup, "not one");
    const back = await goBack(home, true);
    assert.equal(back.ok, false);
    assert.match(back.detail, /cannot be used.*Nothing changed/s);
    assert.equal(current(), now);
    assert.equal(runningCore(home)?.pid, pid);
    assert.equal((await goBack(home)).ok, true);
  });

  test("a switch that is cut off anywhere keeps its way back, and the data", async () => {
    const two = commit("two for cuts");
    assert.equal((await update(home)).ok, true);
    assert.equal((await goBack(home)).ok, true);
    let was = "";
    const cuts = await everyCut(
      `import { update } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
       import { resolveHome } from ${JSON.stringify(new URL("../storage/home.ts", import.meta.url).href)};
       await update(resolveHome(${JSON.stringify(home.root)}));`,
      "left.json",
      async (at, { said }) => {
        const where = `cut ${at}: ${said}`;
        assert.ok(readFileSync(notes, "utf8").startsWith(was), where);
        if (current() === two) {
          const back = await goBack(home, true);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
          // What it was when the switch began.
          assert.equal(readFileSync(notes, "utf8"), `${was}one\n`, where);
        } else assert.equal(await startApp(home), undefined, where);
        assert.equal(current(), one, where);
      },
      "kill",
      async () => {
        was = readFileSync(notes, "utf8");
      },
    );
    assert.ok(cuts > 6, `${cuts} cuts`);
  });

  test("going back with the data, cut off anywhere, can be done again", async () => {
    const two = commit("two for going back");
    let then = "";
    const seen = new Set<string | undefined>();
    const cuts = await everyCut(
      `import { goBack } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
       import { resolveHome } from ${JSON.stringify(new URL("../storage/home.ts", import.meta.url).href)};
       await goBack(resolveHome(${JSON.stringify(home.root)}), true);`,
      "restoring.json",
      async (at, { said, signal }) => {
        const where = `cut ${at}: ${said}`;
        seen.add(current());
        if (signal !== null && current() === two) {
          const back = await goBack(home, true);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
        } else if (runningCore(home) === undefined)
          assert.equal(await startApp(home), undefined, where);
        assert.equal(current(), one, where);
        assert.equal(readFileSync(notes, "utf8"), `${then}one\n`, where);
      },
      "kill",
      async () => {
        then = readFileSync(notes, "utf8");
        const moved = await update(home);
        assert.equal(moved.ok, true, moved.detail);
      },
    );
    assert.ok(cuts > 6, `${cuts} cuts`);
    assert.deepEqual([...seen].sort(), [one, two].sort());
  });

  /** A program that moves the app, to be cut off. */
  const moving = (code: string) =>
    `import { goBack, update } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
     import { resolveHome } from ${JSON.stringify(new URL("../storage/home.ts", import.meta.url).href)};
     const home = resolveHome(${JSON.stringify(home.root)});
     ${code}`;
  const earlier = () => versionAt(app, "previous")?.commit;
  const lefts = () => allLeft(leftOf(app)).map(({ commit }) => commit);

  test("going forth and back, cut off anywhere, leads to the one asked for", async () => {
    const two = commit("two for forth and back");
    assert.equal((await update(home)).ok, true);
    for (const [to, other] of [
      [one, two],
      [two, one],
    ])
      await everyCut(
        moving("await goBack(home);"),
        "links.json",
        async (at, { said, signal }) => {
          const where = `to ${to === one ? "one" : "two"}, cut ${at}: ${said}`;
          // Not there yet: asked once more, it gets there.
          if (current() !== to || earlier() !== other) {
            assert.notEqual(signal, null, where);
            const again = await goBack(home);
            assert.equal(again.ok, true, `${where} ${again.detail}`);
          }
          assert.equal(current(), to, where);
          assert.equal(earlier(), other, where);
        },
        "kill",
        async () => {
          if (current() === to) assert.equal((await goBack(home)).ok, true);
          assert.equal(current(), other);
        },
      );
    if (current() !== one) assert.equal((await goBack(home)).ok, true);
  });

  test("an update that returns by itself, cut off anywhere, comes back to what ran", async () => {
    const older = earlier();
    commit("no-start");
    const was = lefts();
    await everyCut(
      moving("await update(home);"),
      "links.json",
      async (at, { said }) => {
        const where = `cut ${at}: ${said}`;
        // On its way back already, or still there: only what never left has nothing to go back from.
        const links = readJson<{ back: boolean }>(join(app.root, "links.json"));
        if (current() === one && (links?.back !== true || earlier() === older))
          await finishSwitch(app);
        else {
          const back = await goBack(home);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
        }
        assert.equal(current(), one, where);
      },
      "kill",
      async () => {
        await stop();
        await finishSwitch(app);
        await point(
          app,
          join(app.versions, one.slice(0, 12)),
          older && join(app.versions, older.slice(0, 12)),
        );
        assert.equal(await startApp(home), undefined);
      },
    );
    assert.equal(earlier(), older);
    assert.deepEqual(lefts(), was);
  });

  test("two updates cut off just before the switch forget no backup", async () => {
    const two = commit("two for two cuts");
    assert.equal((await update(home)).ok, true);
    assert.equal(leftOf(app)?.commit, one);
    commit("three for two cuts");
    for (let times = 0; times < 3; times++) {
      const { signal } = await cutAt(
        moving("await update(home);"),
        "links.json",
        0,
      );
      assert.equal(signal, "SIGKILL");
      assert.equal(current(), two);
      assert.deepEqual(lefts(), [two, one]);
    }
    const back = await goBack(home, true);
    assert.equal(back.ok, true, back.detail);
    assert.equal(current(), one);
  });

  test("a plain way back, cut off anywhere, takes nothing from the data", async () => {
    commit("two for a plain way back");
    let was = "";
    const seen = new Set<boolean>();
    const cuts = await everyCut(
      moving("await goBack(home);"),
      "links.json",
      async (at, { said }) => {
        const where = `cut ${at}: ${said}`;
        seen.add(current() === one);
        if (current() !== one) {
          const back = await goBack(home);
          assert.equal(back.ok, true, `${where} ${back.detail}`);
        } else if (runningCore(home) === undefined)
          assert.equal(await startApp(home), undefined, where);
        assert.equal(current(), one, where);
        // It only went on: a start each, and nothing taken away.
        assert.match(
          readFileSync(notes, "utf8").slice(was.length),
          /^(one\n)+$/,
          where,
        );
        assert.ok(readFileSync(notes, "utf8").startsWith(was), where);
      },
      "kill",
      async () => {
        const moved = await update(home);
        assert.equal(moved.ok, true, moved.detail);
        was = readFileSync(notes, "utf8");
      },
    );
    assert.ok(cuts > 5, `${cuts} cuts`);
    assert.equal(seen.size, 2);
  });

  test("a full disk stops a switch before anything changed", async () => {
    let was = "";
    await everyCut(
      `import { update } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
       import { resolveHome } from ${JSON.stringify(new URL("../storage/home.ts", import.meta.url).href)};
       console.log(JSON.stringify(await update(resolveHome(${JSON.stringify(home.root)}))));`,
      "backups",
      async (at, { said }) => {
        const where = `full from ${at}: ${said}`;
        const now = readFileSync(notes, "utf8");
        assert.ok(now.startsWith(was), where);
        assert.notEqual(runningCore(home), undefined, where);
        if (current() !== one)
          assert.equal((await goBack(home)).ok, true, where);
        assert.equal(current(), one, where);
      },
      "full",
      async () => {
        was = readFileSync(notes, "utf8");
      },
    );
  });

  test("a Core that does not get ready is ended, so that it leaves the data alone", async () => {
    await stop();
    const main = join(versionAt(app, "current")?.folder ?? "", "core/main.js");
    const was = readFileSync(main);
    const pid = join(base, "slow-pid");
    writeFileSync(
      main,
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => {}, 1000);`,
    );
    assert.match(
      (await startApp(home, process.env, undefined, 4000)) ?? "",
      /No Core is running/,
    );
    assert.equal(alive(Number(readFileSync(pid, "utf8"))), false);
    // One that crashes is seen at once, though a signal ended it.
    writeFileSync(main, 'process.kill(process.pid, "SIGKILL");');
    assert.match((await startApp(home)) ?? "", /stopped while it started/);
    // One that hangs, as Node can while it ends, is not waited for either.
    writeFileSync(
      main,
      'process.on("SIGTERM", () => {}); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);',
    );
    const at = Date.now();
    assert.match((await startApp(home)) ?? "", /stopped while it started/);
    assert.ok(Date.now() - at < 60_000);
    writeFileSync(main, was);
    assert.equal(await startApp(home), undefined);
  });

  test("cannot be changed by what agents run", async () => {
    const at = versionAt(app, "current")?.folder ?? "";
    for (const command of [
      `echo x >> ${home.command}`,
      `echo x >> ${at}/bin/node`,
      `echo x >> ${app.pnpm}`,
      `echo x >> ${at}/core/main.js`,
      `echo x > ${at}/new`,
      `echo x > ${app.store}/new`,
      `echo x > ${app.repository}/config`,
      `chmod 777 ${home.command}`,
      `ln -sfn ${repo} ${app.current}`,
      `mv ${app.root} ${app.root}-moved`,
      `rm -r ${app.root}`,
      `umount ${app.root}`,
      `mount --bind ${repo} ${app.root}`,
    ])
      assert.throws(
        () =>
          execFileSync(...fenced("sh", ["-c", command]), { stdio: "ignore" }),
        command,
      );
    assert.equal(current(), one);
  });

  test("a build reaches only its own version", async () => {
    const held = [
      home.command,
      join(versionAt(app, "current")?.folder ?? "", "x"),
      notes,
    ];
    commit(
      "reaching",
      `mkdir -p dist && cp page/* dist/; ${held.map((path) => `echo planted >> ${path}`).join("; ")}; true`,
    );
    const outcome = await update(home);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.doesNotMatch(readFileSync(home.command, "utf8"), /planted/);
    assert.equal(existsSync(join(app.versions, one.slice(0, 12), "x")), false);
  });

  test("brings an installed desktop app along, and back", async () => {
    const script = join(base, "app.ts");
    writeFileSync(script, APP("0"));
    execFileSync(process.execPath, [script, "--to", join(base, "first")]);
    // A link where the entry goes leads it nowhere else.
    const held = join(base, "held");
    writeFileSync(held, "as it was");
    symlinkSync(held, home.launcher);
    await installDesktop(home, downloadOf(join(base, "first/app.tar.gz")));
    assert.equal(readFileSync(held, "utf8"), "as it was");
    const desktop = () => installedDesktop(home)?.version;
    assert.equal(desktop(), "0");

    const next = commit("with-app", undefined, APP("1"));
    const steps: string[] = [];
    const moved = await update(home, undefined, undefined, (step) =>
      steps.push(step),
    );
    assert.equal(moved.ok, true, moved.detail);
    assert.match(moved.detail, /desktop app is new too/);
    assert.deepEqual(steps.slice(-3), ["packages", "pack", "unpack"]);
    assert.equal(desktop(), "1");

    // That version named no desktop app; what was there with it comes back.
    assert.equal((await goBack(home)).ok, true);
    assert.equal(desktop(), "0");
    assert.equal((await update(home)).ok, true);
    assert.equal(current(), next);
    assert.equal(desktop(), "1");

    // Core never waits for it.
    const bare = commit("no-app", undefined, "process.exit(1)");
    const alone = await update(home);
    assert.equal(alone.ok, true, alone.detail);
    assert.match(alone.detail, /desktop app stays at 1/);
    assert.equal(current(), bare);
    assert.match((await update(home)).detail, /up to date.*stays at 1/s);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(desktop(), "1");
  });
});
