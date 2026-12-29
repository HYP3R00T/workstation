// Installing the app and moving it, with a small stand-in for Workstation: what is built, what is tried, and the way
// back. Most of what happens when one is cut off is in update-cut-off, update-returns, back-cut-off and back-with-data.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, test } from "vitest";
import { versionAt, versionOf } from "../../base/storage/app.ts";
import { downloadOf } from "../../base/storage/download.ts";
import { fenced, openFence } from "../../safety/fence/fence.ts";
import { cutAt, everyCut } from "../../testing/cut-off.ts";
import { APP, standIn } from "../../testing/stand-in-app.ts";
import { startApp } from "./app.ts";
import { installDesktop, installedDesktop } from "./desktop.ts";
import { finishSwitch } from "./left.ts";
import { alive, runningCore } from "./swap.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();

const {
  base,
  repo,
  home,
  app,
  notes,
  current,
  earlier,
  lefts,
  commit,
  moving,
  stop,
  begin,
  end,
} = standIn("ws-app-");
let one = "";
let tried = "";

describe("the app", { skip: !state.on }, () => {
  beforeAll(async () => {
    await begin();
    one = commit("one");
  });
  afterAll(end);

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
    // Kept for another try, until an update works.
    tried = failed.to ?? "";
    assert.notEqual(versionOf(app, tried), undefined);
  });

  test("goes back with the data from then, also after going back and forth", async () => {
    const two = commit("two again");
    assert.equal((await update(home)).ok, true);
    assert.equal(versionOf(app, tried), undefined);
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

  test("the data waits while Workstation runs from somewhere else, which has it open", async () => {
    commit("elsewhere");
    assert.equal((await update(home)).ok, true);
    const now = current();
    await stop();
    const other = spawn(process.execPath, ["apps/core/src/main.ts"], {
      ...{ cwd: repo, stdio: "ignore" },
      env: { ...process.env, WORKSTATION_HOME: home.root },
    });
    while (runningCore(home)?.pid !== other.pid) await delay(50);
    const was = readFileSync(notes, "utf8");
    const waits = await goBack(home, true);
    assert.equal(waits.ok, false);
    assert.match(waits.detail, /runs from .*Stop it there first/);
    assert.equal(current(), now);
    assert.equal(readFileSync(notes, "utf8"), was);
    await stop();
    const back = await goBack(home, true);
    assert.equal(back.ok, true, back.detail);
    assert.equal(current(), one);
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

  test("a full disk stops a switch before anything changed", async () => {
    let was = "";
    await everyCut(
      `import { update } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
       import { resolveHome } from ${JSON.stringify(new URL("../../base/storage/home.ts", import.meta.url).href)};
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

  test("a way back cut in the middle, then a start and an update: the way back is to what ran", async () => {
    const two = commit("two for a start in between");
    assert.equal((await update(home)).ok, true);
    for (let at = 0; current() !== earlier(); at++) {
      assert.equal(current(), two);
      await cutAt(moving("await goBack(home);"), "links.json", at);
    }
    assert.equal(await startApp(home), undefined);
    const three = commit("three for a start in between");
    assert.equal((await update(home)).ok, true);
    assert.deepEqual([current(), earlier(), lefts()[0]], [three, two, two]);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), two);
  });

  test("a note of the links that is older than they are moves nothing", async () => {
    const was = [current(), earlier()];
    const note = join(app.root, "links.json");
    const name = (commit = "") => commit.slice(0, 12);
    for (const again of [false, true]) {
      // Left by a way back to `one`, which then was updated by itself.
      writeFileSync(
        note,
        JSON.stringify({
          from: { current: name(was[1]), previous: name(one) },
          to: { current: name(one), previous: name(was[1]) },
          back: true,
        }),
      );
      await finishSwitch(app, again);
      assert.deepEqual([current(), earlier()], was);
      assert.equal(existsSync(note), false);
    }
  });
});
