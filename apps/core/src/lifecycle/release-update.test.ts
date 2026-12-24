// Moving the installed app to a release: which ones are offered, that only the file that was published is taken, and that
// the way back is as for any other version. GitHub's list is a file here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { openFence } from "../fence/fence.ts";
import { packageIn, versionAt } from "../storage/app.ts";
import { checksum } from "../storage/download.ts";
import { standIn } from "../testing/stand-in-app.ts";
import { updateNewest, updateToRelease } from "./release-update.ts";
import { channelOf, listReleases, offered } from "./releases.ts";
import { goBack, update } from "./update.ts";

const state = await openFence();
const skip = state.on ? false : state.why;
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
) {
  const at = join(base, "published", version);
  const name = `workstation-${version}-${process.platform}-${process.arch}`;
  cpSync(folder, join(at, name), { recursive: true, verbatimSymlinks: true });
  const about = packageIn(folder);
  writeFileSync(
    join(at, name, "package.json"),
    JSON.stringify({
      ...{ ...about, version, release: true },
      ...{ platform: process.platform, arch: process.arch, ...change },
    }),
  );
  execFileSync("tar", ["-C", at, "-czf", join(at, `${name}.tar.gz`), name]);
  // It holds a whole Node, and /tmp is small.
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
  before(async () => {
    await s.begin();
    process.env.WORKSTATION_RELEASES = pathToFileURL(list).href;
    keepList();
    one = commit("one");
    assert.equal((await update(home, undefined, s.repo)).ok, true);
  });
  after(s.end);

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
    cpSync(versionAt(app, "current")?.folder ?? "", made, {
      ...{ recursive: true, verbatimSymlinks: true },
    });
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
});
