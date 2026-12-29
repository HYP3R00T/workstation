// Moving the installed app to a release: which ones are offered, that only the file that was published is taken, and that
// the way back is as for any other version. GitHub's list is a file here.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type Download, packageIn, versionAt } from "../../base/storage/app.ts";
import { checksum, downloadOf } from "../../base/storage/download.ts";
import { openFence } from "../../safety/fence/fence.ts";
import { APP, copyFolder, standIn } from "../../testing/stand-in-app.ts";
import { startApp } from "./app.ts";
import { installDesktop, installedDesktop } from "./desktop.ts";
import { updateNewest, updateToRelease } from "./release-update.ts";
import { channelOf, listReleases, offered } from "./releases.ts";
import { runningCore } from "./swap.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();
const skip = !state.on;
const s = standIn("ws-release-");
const { base, home, app, current, commit } = s;

const listed: object[] = [];
const list = join(base, "releases.json");
const keepList = () => writeFileSync(list, JSON.stringify(listed));

/** Publishes the version that is in `folder`, as the workflow does. */
function publish(
  version: string,
  folder: string,
  commits: string[],
  change: object = {},
  desktop?: Download,
) {
  const at = join(base, "published", version);
  const name = `workstation-${version}-${process.platform}-${process.arch}`;
  mkdirSync(at, { recursive: true });
  copyFolder(folder, join(at, name));
  const about = packageIn(folder);
  writeFileSync(
    join(at, name, "package.json"),
    JSON.stringify({
      ...{ ...about, version, release: true },
      ...{ platform: process.platform, arch: process.arch, ...change },
      ...(desktop && { desktop }),
    }),
  );
  // Packed the quickest way: how small it is does not matter here.
  const quick = ["--use-compress-program", "gzip -1"];
  execFileSync("tar", [
    ...["-C", at, ...quick, "-cf", join(at, `${name}.tar.gz`), name],
  ]);
  rmSync(join(at, name), { recursive: true });
  writeFileSync(
    join(at, "release.json"),
    JSON.stringify({
      version,
      commit: about?.commit,
      commits: commits.map((one) => one.slice(0, 12)),
    }),
  );
  listed.unshift({
    ...{ tag_name: `v${version}`, draft: false, body: `Notes of ${version}` },
    ...{ html_url: "https://example.com", published_at: "2026-12-24" },
    assets: [`${name}.tar.gz`, "release.json"].map((file) => ({
      name: file,
      digest: `sha256:${checksum(join(at, file))}`,
      browser_download_url: pathToFileURL(join(at, file)).href,
    })),
  });
  keepList();
  return join(at, `${name}.tar.gz`);
}

const choose = (channel: string) => {
  mkdirSync(home.core, { recursive: true });
  writeFileSync(
    join(home.core, "preferences.json"),
    JSON.stringify({ values: { "updates.channel": channel } }),
  );
};

describe("releases", { skip }, () => {
  let one = "";
  let two = "";
  let made = "";
  beforeAll(async () => {
    await s.begin();
    process.env.WORKSTATION_RELEASES = pathToFileURL(list).href;
    keepList();
    one = commit("one");
    assert.equal((await update(home, undefined, s.repo)).ok, true);
  });
  afterAll(s.end);

  test("an app that was built here gets the dev versions, and nothing from its source", async () => {
    assert.equal(channelOf(home), "dev");
    // What an app from before this could keep, and is no choice any more.
    choose("source");
    assert.equal(channelOf(home), "dev");
    two = commit("two");
    const none = await updateNewest(home);
    assert.deepEqual(
      [none.ok, none.detail],
      [true, "There is no dev version yet."],
    );
    assert.equal(current(), one);
    const moved = await update(home, "main");
    assert.equal(moved.ok, true, moved.detail);
    // Kept apart: the app tidies old versions away.
    made = join(base, "made");
    copyFolder(versionAt(app, "current")?.folder ?? "", made);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), one);
  });

  test("a dev version is offered only to who chose them, and moves the app", async () => {
    publish("0.2.0-dev.1", made, [two, one]);
    choose("stable");
    assert.deepEqual(await listReleases("stable"), []);
    assert.equal(
      (await updateNewest(home)).detail,
      "There is no stable version yet.",
    );
    choose("dev");
    const moved = await updateNewest(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.match(moved.detail, /^Updated to 0\.2\.0-dev\.1\./);
    const now = versionAt(app, "current");
    assert.equal(basename(now?.folder ?? ""), "0.2.0-dev.1");
    assert.equal(existsSync(join(app.root, "download")), false);
    assert.match((await updateNewest(home)).detail, /^Up to date\./);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), one);
  });

  test("one that was built here is behind a release that holds it, also when that is the same commit", async () => {
    const at = (commit: string) =>
      offered("dev", { version: "0.0.0", commit }).then((is) => is?.newer);
    assert.equal(await at(one), true);
    assert.equal(await at(two), true);
    assert.equal(await at("f".repeat(40)), false);
  });

  test("the notes of every dev version that was missed are shown", async () => {
    publish("0.2.0-dev.2", made, [two, one]);
    const offer = await offered("dev", {
      ...{ version: "0.1.9", commit: one, release: true },
    });
    assert.equal(offer?.release.version, "0.2.0-dev.2");
    assert.match(offer?.notes ?? "", /dev\.2\n\nNotes.*dev\.1\n\nNotes/s);
  });

  test("a stable version follows the dev version it was made of, though both are one commit", async () => {
    assert.equal((await updateToRelease(home, "0.2.0-dev.2")).ok, true);
    publish("0.2.0", made, [two, one]);
    choose("stable");
    const moved = await updateNewest(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(versionAt(app, "current")?.version, "0.2.0");
    const back = await goBack(home);
    assert.match(back.detail, /^Back to 0\.2\.0-dev\.2\./);
  });

  test("a commit can still be built here by name, also the one of the release", async () => {
    choose("dev");
    assert.equal((await updateToRelease(home, "0.2.0")).ok, true);
    const moved = await update(home, two);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(versionAt(app, "current")?.release, undefined);
    // And from there to GitHub's again.
    assert.match((await updateNewest(home)).detail, /^Updated to 0\.2\.0\./);
    writeFileSync(join(home.core, "preferences.json"), "{}");
    rmSync(app.about);
    assert.equal(channelOf(home), "stable");
  });

  test("a file that is not the one published changes nothing", async () => {
    const was = versionAt(app, "current")?.folder;
    const file = publish("0.2.1", made, [two, one]);
    writeFileSync(file, `${readFileSync(file)}x`);
    await assert.rejects(updateToRelease(home, "0.2.1"), /not the one/);
    publish("0.2.2", made, [two, one], { version: "9.9.9" });
    await assert.rejects(updateToRelease(home, "0.2.2"), /not Workstation/);
    assert.equal((await updateToRelease(home, "0.2.3")).ok, false);
    assert.equal(versionAt(app, "current")?.folder, was);
    assert.ok(!readdirSync(app.versions).includes("0.2.1"));
  });

  test("the desktop app is there before Core stops, and only the version before stays", async () => {
    const script = join(base, "desktop.ts");
    /** The file of a version of the desktop app. */
    const packed = (version: string) => {
      const to = join(base, "desktops", version);
      writeFileSync(script, APP(version));
      execFileSync(process.execPath, [script, "--to", to]);
      return downloadOf(join(to, "app.tar.gz"));
    };
    const desktops = () => readdirSync(app.desktop.versions).sort();
    const opens = () => installedDesktop(home)?.version;
    await installDesktop(home, packed("a"));
    assert.equal(await startApp(home), undefined);

    // What a copy and a download that were cut off left.
    mkdirSync(join(app.versions, "cut-off/bin"), { recursive: true });
    mkdirSync(join(app.desktop.root, "download/new"), { recursive: true });
    publish("0.3.0", made, [two, one], {}, packed("b"));
    const seen: [string, boolean, string | undefined][] = [];
    const moved = await updateToRelease(home, "0.3.0", (step) =>
      seen.push([step, runningCore(home) !== undefined, opens()]),
    );
    assert.equal(moved.ok, true, moved.detail);
    // Unpacked while the old version ran and was the one that opens.
    assert.deepEqual(seen.at(-1), ["unpack", true, "a"]);
    assert.equal(opens(), "b");
    assert.deepEqual(desktops(), ["a", "b"]);
    assert.equal(existsSync(join(app.desktop.root, "download")), false);
    const kept = () => readdirSync(app.versions).sort();
    const before = basename(versionAt(app, "previous")?.folder ?? "");
    assert.deepEqual(kept(), [before, "0.3.0"].sort());

    // One that does not come holds nothing up.
    const gone = { ...packed("c"), sha256: "0" };
    publish("0.3.1", made, [two, one], {}, gone);
    const alone = await updateToRelease(home, "0.3.1");
    assert.equal(alone.ok, true, alone.detail);
    assert.match(alone.detail, /desktop app stays at b/);
    assert.deepEqual(kept(), ["0.3.0", "0.3.1"]);
    assert.deepEqual(desktops(), ["b"]);

    assert.equal((await goBack(home)).ok, true);
    assert.equal(opens(), "b");
    assert.deepEqual(kept(), ["0.3.0", "0.3.1"]);
  });

  test("a release that does not run leaves nothing behind", async () => {
    const was = readdirSync(app.versions).sort();
    const bad = join(base, "bad");
    copyFolder(made, bad);
    const main = join(bad, "core/main.js");
    writeFileSync(
      main,
      readFileSync(main, "utf8").replace('NAME = "two"', 'NAME = "no-start"'),
    );
    publish("0.3.2", bad, [two, one]);
    const failed = await updateToRelease(home, "0.3.2");
    assert.equal(failed.reverted, true, failed.detail);
    assert.deepEqual(readdirSync(app.versions).sort(), was);
  });

  test("a version that a program still runs from stays until that ended", async () => {
    const old = versionAt(app, "current")?.folder ?? "";
    // A program is known by its file, so this version needs a Node of its own.
    rmSync(join(old, "bin/node"));
    copyFileSync(process.execPath, join(old, "bin/node"));
    const runs = spawn(join(old, "bin/node"), [
      "-e",
      "setInterval(() => {}, 9e3)",
    ]);
    const ended = once(runs, "exit");
    try {
      await once(runs, "spawn");
      for (const next of ["0.3.3", "0.3.4"]) {
        publish(next, made, [two, one]);
        assert.equal((await updateToRelease(home, next)).ok, true);
      }
      assert.equal(existsSync(old), true);
    } finally {
      runs.kill("SIGKILL");
      await ended;
    }
    publish("0.3.5", made, [two, one]);
    assert.equal((await updateToRelease(home, "0.3.5")).ok, true);
    assert.equal(existsSync(old), false);
  });
});
