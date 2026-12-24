// Trying a version with the stand-in app: keeping it, going back with and without a change to how data is stored, and what
// happens when it does not run or is cut off.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fenced, openFence } from "../fence/fence.ts";
import { versionAt } from "../storage/app.ts";
import { downloadOf } from "../storage/download.ts";
import { dataFolderAt } from "../storage/home.ts";
import { everyCut } from "../testing/cut-off.ts";
import { APP, standIn } from "../testing/stand-in-app.ts";
import { ALLOWS, SILENT } from "../worktrees/finished.ts";
import { startApp } from "./app.ts";
import { installDesktop, installedDesktop } from "./desktop.ts";
import { leftOf, trialOf } from "./left.ts";
import { changed, marksOf } from "./marks.ts";
import { runningCore } from "./swap.ts";
import {
  asideText,
  keepTrial,
  planTrial,
  trialText,
  wayBack,
} from "./trial.ts";
import { goBack, tryVersion, update } from "./update.ts";

const state = await openFence();
const skip = state.on ? false : state.why;
const s = standIn("ws-try-");
const { home, app, data, notes, current, commit, git, repo } = s;
const read = () => readFileSync(notes, "utf8");
const durable = dataFolderAt(data).durable;

/** The conversation store, with only what is looked at here. */
function store(work: (db: DatabaseSync) => void): void {
  mkdirSync(join(durable, ".."), { recursive: true });
  const db = new DatabaseSync(durable);
  work(db);
  db.close();
}
const nextId = (db: DatabaseSync) =>
  db.prepare("INSERT INTO record_ids DEFAULT VALUES").run().lastInsertRowid;
/** A message that waits until a running answer ends. */
const queue = () =>
  store((db) =>
    db
      .prepare("INSERT INTO submissions VALUES (?, 'queued', '{}')")
      .run(nextId(db)),
  );
/** It gets its turn. */
const place = () =>
  store((db) => {
    const { id } = db.prepare("SELECT max(id) AS id FROM entries").get() ?? {};
    db.prepare(
      "UPDATE submissions SET status = 'done', record = json_object('entry', ?)",
    ).run(id as number);
  });
const write = (from: "owner" | "agent") =>
  store((db) =>
    db.prepare("INSERT INTO entries (id, record) VALUES (?, ?)").run(
      nextId(db),
      JSON.stringify({
        kind: "workstation.user",
        data: { from: { source: { kind: from } } },
      }),
    ),
  );

describe("a trial", { skip }, () => {
  let zero = "";
  let one = "";
  /** What `left.json` and the links say, to be the same after a trial that is over. */
  const ways = () => [
    leftOf(app),
    current(),
    versionAt(app, "previous")?.commit,
  ];
  let usual: ReturnType<typeof ways>;
  const isOver = (where = "after the trial") => {
    assert.equal(trialOf(app), undefined, where);
    assert.deepEqual(ways(), usual, where);
  };
  /** Commits a version on a branch of its own, from what runs. */
  const branch = (name: string, desktop?: string) => {
    git("checkout", "-q", "-B", name.replaceAll(" ", "-"), one);
    const made = commit(name, undefined, desktop);
    git("checkout", "-q", "main");
    return made;
  };
  const tried = async (want: string) => {
    const outcome = await tryVersion(home, want);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.equal(current(), git("rev-parse", want));
    return outcome.detail;
  };

  before(async () => {
    await s.begin();
    zero = commit("zero");
    assert.equal((await update(home, undefined, repo)).ok, true);
    assert.equal(await startApp(home), undefined);
    store((db) =>
      db.exec(`CREATE TABLE record_ids (id INTEGER PRIMARY KEY);
        CREATE TABLE entries (id INTEGER PRIMARY KEY, record TEXT);
        CREATE TABLE submissions (id INTEGER PRIMARY KEY, status TEXT, record TEXT);
        CREATE TABLE documents (id INTEGER PRIMARY KEY, kind TEXT);
        CREATE TABLE document_revisions (document_id INTEGER, version INTEGER);
        INSERT INTO documents VALUES (1, 'plan');
        INSERT INTO document_revisions VALUES (1, 1);`),
    );
    write("owner");
    one = commit("one");
    assert.equal((await update(home)).ok, true);
    usual = ways();
    assert.equal(usual[2], zero);
  });
  after(s.end);

  test("says first what it newly allows, as an update's card does, and all of it", async () => {
    git("checkout", "-q", "-B", "allowing", one);
    const change = (path: string, message: string) => {
      mkdirSync(join(repo, path, ".."), { recursive: true });
      writeFileSync(join(repo, path), message);
      git("add", "-A");
      git("commit", "-q", "-m", message);
    };
    change("a", "feat: sound\n\nAllows: A studio can play \u001b[2Jsound.");
    change("apps/core/src/fence/fence.ts", "fix: open the fence");
    for (let at = 0; at < 11; at++)
      change("a", `feat: more ${at}\n\nAllows: More of ${at}.`);
    git("checkout", "-q", "main");
    const text = trialText(await planTrial(home, "allowing"));
    const lines = text.split("\n");
    assert.match(lines[0] ?? "", /^allowing, \w{7}: 13 changes/);
    assert.deepEqual(lines.slice(1, 14), [
      ALLOWS,
      ...Array.from({ length: 11 }, (_, at) => `  More of ${10 - at}.`),
      "  A studio can play  [2Jsound.",
    ]);
    assert.deepEqual(lines.slice(14, 17), [
      SILENT,
      "  fix: open the fence",
      "All changes:",
    ]);
    assert.match(text, /\n {2}and 3 more\n/);
  });

  test("says what it brings, and refuses what could not come back", async () => {
    branch("next");
    const plan = await planTrial(home, "next");
    assert.deepEqual([plan.subjects, plan.lacks], [["next"], 0]);
    assert.equal(plan.uncommitted, false);
    await assert.rejects(planTrial(home), /is what runs now/);
    await assert.rejects(planTrial(home, "nowhere"), /no commit nowhere/);
    git("checkout", "-q", "-b", "old", zero);
    git("rm", "-q", "apps/core/src/lifecycle/trial.ts");
    git("commit", "-q", "-m", "old");
    writeFileSync(join(repo, "loose"), "");
    // What is checked out, without a name for it.
    await assert.rejects(planTrial(home), /Merge .* into it.*preview --core/);
    rmSync(join(repo, "loose"));
    git("checkout", "-q", "main");
    isOver();
  });

  test("goes back with everything when data is stored as before", async () => {
    const was = read();
    queue();
    assert.match(await tried("next"), /Trying.*keep.*back/);
    // One from before gets its turn, one is written, and one waits.
    write("owner");
    place();
    assert.equal((await wayBack(home))?.messages, 0);
    write("agent");
    queue();
    const way = await wayBack(home);
    assert.deepEqual([way?.to, way?.data, way?.messages], [one, false, 1]);
    assert.match(asideText(way ?? assert.fail()), /stays/);
    const back = await goBack(home);
    assert.equal(back.ok, true, back.detail);
    assert.equal(read(), `${was}next\none\n`);
    isOver();
  });

  test("going back twice moves to the version before, as it did without a trial", async () => {
    await tried("next");
    assert.equal((await goBack(home)).ok, true);
    isOver();
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), zero);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), one);
    usual = ways();
  });

  test("goes back with the data from before when it is stored in another way", async () => {
    branch("migrates");
    const was = read();
    await tried("migrates");
    write("owner");
    write("owner");
    const way = await wayBack(home);
    assert.deepEqual([way?.data, way?.messages], [true, 2]);
    assert.match(
      asideText(way ?? assert.fail()),
      /files, settings and secrets\. You wrote 2 messages\. .*set aside in .*-before-restore-/,
    );
    const back = await goBack(home);
    assert.equal(back.ok, true, back.detail);
    assert.equal(read(), `${was}one\n`);
    const aside = /since is in (\S+)\.( |$)/.exec(back.detail)?.[1] ?? "";
    assert.equal(
      readFileSync(join(aside, "notes"), "utf8"),
      `${was}migrates\n`,
    );
    isOver();
  });

  test("goes back by itself when it does not run", async () => {
    branch("no-start");
    const was = read();
    const outcome = await tryVersion(home, "no-start");
    assert.equal(outcome.reverted, true, outcome.detail);
    assert.equal(read(), `${was}one\n`);
    isOver();
  });

  test("goes back while Core is down", async () => {
    await tried("next");
    process.kill(runningCore(home)?.pid ?? 0, "SIGKILL");
    assert.equal((await goBack(home)).ok, true);
    assert.notEqual(runningCore(home), undefined);
    isOver();
  });

  test("waits while Workstation runs from somewhere else, which has the data open", async () => {
    await tried("migrates");
    await s.stop();
    const was = read();
    git("checkout", "-q", "migrates");
    const other = spawn(process.execPath, ["apps/core/src/main.ts"], {
      ...{ cwd: repo, stdio: "ignore" },
      env: { ...process.env, WORKSTATION_HOME: home.root },
    });
    while (runningCore(home)?.pid !== other.pid) await delay(50);
    const back = await goBack(home);
    assert.equal(back.ok, false);
    assert.match(back.detail, /runs from .*Stop it there first/);
    assert.notEqual(trialOf(app), undefined);
    assert.equal(read(), `${was}migrates\n`);
    await s.stop();
    git("checkout", "-q", "main");
    assert.equal((await goBack(home)).ok, true);
    isOver();
  });

  test("starts Workstation when it was stopped", async () => {
    await s.stop();
    await tried("next");
    assert.notEqual(runningCore(home), undefined);
    assert.equal((await goBack(home)).ok, true);
    isOver();
  });

  test("no update and no second trial comes in between", async () => {
    await tried("next");
    commit("main went on");
    const pid = runningCore(home)?.pid;
    for (const outcome of [
      await update(home),
      await update(home, "main"),
      await tryVersion(home, "main").catch((error) => ({
        ...{ ok: false, detail: String(error) },
      })),
    ]) {
      assert.equal(outcome.ok, false);
      assert.match(outcome.detail, /workstation keep, or workstation back/);
    }
    assert.equal(runningCore(home)?.pid, pid);
    assert.notEqual(trialOf(app), undefined);
    assert.equal((await goBack(home)).ok, true);
    isOver();
    git("reset", "-q", "--hard", one);
  });

  test("what runs in the fence cannot begin or end one", async () => {
    await tried("next");
    const was = readFileSync(join(app.root, "left.json"), "utf8");
    for (const command of [
      `echo '{}' > ${app.root}/left.json`,
      `rm ${app.root}/left.json`,
      `ln -sfn versions/${one.slice(0, 12)} ${app.current}`,
    ])
      assert.throws(() =>
        execFileSync(...fenced("sh", ["-c", command]), { stdio: "ignore" }),
      );
    assert.equal(readFileSync(join(app.root, "left.json"), "utf8"), was);
    assert.equal((await goBack(home)).ok, true);
    isOver();
  });

  for (const [name, code] of [
    ["the way in", "await tryVersion(home, 'migrates');"],
    ["the way back", "await goBack(home);"],
  ] as const)
    test(`cut off anywhere on ${name}, going back still works`, async () => {
      let was = "";
      const cuts = await everyCut(
        `import { goBack, tryVersion } from ${JSON.stringify(new URL("./update.ts", import.meta.url).href)};
         import { resolveHome } from ${JSON.stringify(new URL("../storage/home.ts", import.meta.url).href)};
         const home = resolveHome(${JSON.stringify(home.root)});
         ${code}`,
        name === "the way in" ? "left.json" : "restoring.json",
        async (at, { said }) => {
          const where = `cut ${at}: ${said}`;
          if (leftOf(app)?.trial !== undefined) {
            const back = await goBack(home);
            assert.equal(back.ok, true, `${where} ${back.detail}`);
          } else if (runningCore(home) === undefined)
            assert.equal(await startApp(home), undefined, where);
          assert.equal(current(), one, where);
          assert.equal(read().replace(was, ""), "one\n", where);
          assert.equal(trialOf(app), undefined, where);
          assert.deepEqual(leftOf(app), usual[0], where);
        },
        "kill",
        async () => {
          // Cut between the two notes at the end, the link alone is left as it was.
          rmSync(app.previous, { force: true });
          execFileSync("ln", [
            "-s",
            `versions/${zero.slice(0, 12)}`,
            app.previous,
          ]);
          was = read();
          if (name === "the way back") await tried("migrates");
        },
      );
      assert.ok(cuts > 6, `${cuts} cuts`);
    });

  test("brings the desktop app along, and back, also after others were installed", async () => {
    const desk = (version: string) => {
      const to = join(s.base, `desk-${version}`);
      const script = join(s.base, `desk-${version}.ts`);
      writeFileSync(script, APP(version));
      execFileSync(process.execPath, [script, "--to", to]);
      return downloadOf(join(to, "app.tar.gz"));
    };
    await installDesktop(home, desk("0"));
    branch("with desktop", APP("1"));
    await tried("with-desktop");
    assert.equal(installedDesktop(home)?.version, "1");
    await installDesktop(home, desk("2"));
    await installDesktop(home, desk("3"));
    const back = await goBack(home);
    assert.equal(back.ok, true, back.detail);
    assert.equal(installedDesktop(home)?.version, "0");
    isOver();
  });

  test("kept, it is what is installed, and an update says what main lacks", async () => {
    await tried("next");
    const pid = runningCore(home)?.pid;
    const kept = await keepTrial(home);
    assert.equal(kept.ok, true, kept.detail);
    assert.match(kept.detail, /main does not have it yet/);
    assert.equal(runningCore(home)?.pid, pid);
    assert.equal(trialOf(app), undefined);
    assert.equal((await keepTrial(home)).ok, false);
    assert.match(
      (await update(home)).detail,
      /up to date\. main does not have 1 change running here/,
    );
    commit("main went on");
    assert.match(
      (await update(home)).detail,
      /1 change for you, but not 1 change/,
    );
    assert.equal(current(), git("rev-parse", "next"));
    // Once main has it, updates come as before.
    git("merge", "-q", "-X", "ours", "-m", "merge", "next");
    assert.equal((await update(home)).ok, true);
    assert.equal(current(), git("rev-parse", "main"));
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), git("rev-parse", "next"));
  });

  test("keeping one runs nothing of the repository outside the fence", async () => {
    branch("again");
    await tried("again");
    const mark = join(app.root, "ran");
    // What an agent could put there: a program to fetch with.
    git("remote", "add", "up", repo);
    git("config", "remote.up.uploadpack", `touch ${mark}; git-upload-pack`);
    git("update-ref", "refs/remotes/up/main", "main");
    git("config", "branch.main.remote", "up");
    git("config", "branch.main.merge", "refs/heads/main");
    const cli = new URL("../cli/update.ts", import.meta.url).pathname;
    const said = execFileSync(
      process.execPath,
      [cli, "keep", "--home", home.root],
      { encoding: "utf8" },
    );
    assert.match(said, /main does not have it yet/);
    assert.equal(existsSync(mark), false);
  });

  test("only a change to what was there is another way to store it", async () => {
    await s.stop();
    const folder = dataFolderAt(data);
    const then = marksOf(folder);
    const now = (sql: string) => {
      store((db) => db.exec(sql));
      return changed(then, marksOf(folder));
    };
    assert.equal(now("CREATE TABLE more (id INTEGER)"), false);
    assert.equal(now("INSERT INTO documents VALUES (2, 'other')"), false);
    assert.equal(now("INSERT INTO document_revisions VALUES (2, 7)"), false);
    assert.equal(now("INSERT INTO document_revisions VALUES (1, 2)"), true);
    assert.equal(now("DELETE FROM document_revisions"), false);
    assert.equal(now("ALTER TABLE entries ADD COLUMN x TEXT"), true);
    assert.equal(existsSync(notes), true);
  });
});
