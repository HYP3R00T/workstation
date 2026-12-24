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

  test("without one, an app that was built here follows its source", async () => {
    assert.equal(channelOf(home), "source");
    choose("stable");
    assert.equal(channelOf(home), "stable");
    two = commit("two");
    const moved = await updateNewest(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(current(), two);
    // Kept apart: the app tidies old versions away.
    made = join(base, "made");
    cpSync(versionAt(app, "current")?.folder ?? "", made, {
      ...{ recursive: true, verbatimSymlinks: true },
    });
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), one);
  });

  test("a beta is offered only to who chose betas, and moves the app", async () => {
    publish("0.2.0-beta.1", made, [two, one]);
    assert.deepEqual(await listReleases("stable"), []);
    choose("beta");
    const moved = await updateNewest(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.match(moved.detail, /^Updated to 0\.2\.0-beta\.1\./);
    const now = versionAt(app, "current");
    assert.equal(basename(now?.folder ?? ""), "0.2.0-beta.1");
    assert.equal(existsSync(join(app.root, "download")), false);
    assert.match((await updateNewest(home)).detail, /^Up to date\./);
    assert.equal((await goBack(home)).ok, true);
    assert.equal(current(), one);
  });

  test("one that was built here is behind only a release that holds it and more", async () => {
    const at = (commit: string) =>
      offered("beta", { version: "0.1.0", commit }).then((is) => is?.newer);
    assert.equal(await at(one), true);
    assert.equal(await at(two), false);
    assert.equal(await at("f".repeat(40)), false);
  });

  test("the notes of every beta that was missed are shown", async () => {
    publish("0.2.0-beta.2", made, [two, one]);
    const offer = await offered("beta", {
      ...{ version: "0.1.9", commit: one, release: true },
    });
    assert.equal(offer?.release.version, "0.2.0-beta.2");
    assert.match(offer?.notes ?? "", /beta\.2\n\nNotes.*beta\.1\n\nNotes/s);
  });

  test("a stable version follows the beta it was made of, though both are one commit", async () => {
    assert.equal((await updateToRelease(home, "0.2.0-beta.2")).ok, true);
    publish("0.2.0", made, [two, one]);
    choose("stable");
    const moved = await updateNewest(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(versionAt(app, "current")?.version, "0.2.0");
    const back = await goBack(home);
    assert.match(back.detail, /^Back to 0\.2\.0-beta\.2\./);
  });

  test("back on the source, the commit of a release is built here", async () => {
    choose("beta");
    assert.equal((await updateToRelease(home, "0.2.0")).ok, true);
    assert.equal(versionAt(app, "current")?.release, true);
    assert.match((await updateNewest(home)).detail, /^Up to date\./);
    choose("source");
    assert.equal(channelOf(home), "source");
    const moved = await updateNewest(home);
    assert.equal(moved.ok, true, moved.detail);
    assert.equal(current(), two);
    assert.equal(versionAt(app, "current")?.release, undefined);
    assert.match((await updateNewest(home)).detail, /^Already up to date\./);
    // Without its source there is nothing to build from.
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
