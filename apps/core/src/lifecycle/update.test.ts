// Installing the app and moving it, with a small stand-in for Workstation: what is built, what is tried, and the way back.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fenced, openFence } from "../fence/fence.ts";
import { versionAt } from "../storage/app.ts";
import { downloadOf } from "../storage/download.ts";
import { resolveHome } from "../storage/home.ts";
import { everyCut } from "../testing/cut-off.ts";
import { APP, standIn } from "../testing/stand-in-app.ts";
import { startApp } from "./app.ts";
import { installDesktop, installedDesktop } from "./desktop.ts";
import { alive, runningCore } from "./swap.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();
const skip = state.on ? false : state.why;

const {
  base,
  repo,
  home,
  app,
  data,
  notes,
  current,
  commit,
  stop,
  begin,
  end,
} = standIn("ws-app-");
let one = "";

describe("the app", { skip }, () => {
  before(async () => {
    await begin();
    one = commit("one");
  });
  after(end);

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
