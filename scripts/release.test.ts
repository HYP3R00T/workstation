// What the commits make of the next release: its version and its notes.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  after,
  type Commit,
  changesApp,
  notesOf,
} from "../apps/core/src/lifecycle/changes.ts";
import {
  compareVersions,
  readVersion,
  type Version,
  versionText,
} from "../apps/core/src/shared/version.ts";
import { nextBeta } from "./release.ts";

const commit = (subject: string, body = ""): Commit => ({
  ...{ hash: "0123456789abcdef", subject, body },
});
const version = (text: string) => readVersion(text) as Version;

test("versions are read and put in order, a beta before what it leads to", () => {
  const order = ["0.2.0-beta.2", "0.2.0-beta.10", "0.2.0", "0.2.1-beta.1"];
  assert.deepEqual(
    [...order].reverse().map(version).sort(compareVersions).map(versionText),
    order,
  );
  for (const not of ["", "v1.0.0", "1.0", "1.0.0-rc.1", "1.0.0/../x"])
    assert.equal(readVersion(not), undefined);
});

test("the commits decide which number goes up", () => {
  const next = (from: string, ...subjects: string[]) =>
    versionText(
      after(
        version(from),
        subjects.map((one) => commit(one)),
      ),
    );
  assert.equal(next("0.1.0", "fix: a"), "0.1.1");
  assert.equal(next("0.1.0", "fix: a", "feat(web): b"), "0.2.0");
  assert.equal(next("0.1.0", "feat!: a"), "0.2.0");
  assert.equal(next("1.1.0", "feat: a"), "1.2.0");
  assert.equal(next("1.1.0", "fix(core)!: a"), "2.0.0");
  assert.equal(
    versionText(
      after(version("1.1.0"), [commit("fix: a", "BREAKING CHANGE: b")]),
    ),
    "2.0.0",
  );
});

test("betas count up, and begin again when the version they lead to changes", () => {
  const next = (subjects: string[], ...released: string[]) =>
    versionText(
      nextBeta(
        version("0.1.0"),
        subjects.map((one) => commit(one)),
        released.map(version),
      ),
    );
  assert.equal(next(["fix: a"]), "0.1.1-beta.1");
  assert.equal(next(["fix: a"], "0.1.1-beta.1"), "0.1.1-beta.2");
  assert.equal(next(["feat: b", "fix: a"], "0.1.1-beta.2"), "0.2.0-beta.1");
});

test("what is not in the app makes no release", () => {
  assert.equal(changesApp(commit("docs: a")), false);
  assert.equal(changesApp(commit("test(core): a")), false);
  assert.equal(changesApp(commit("refactor: a")), true);
  assert.equal(changesApp(commit("Say something")), true);
});

test("the notes say what changed, and first what it allows", () => {
  const notes = notesOf([
    commit("feat(web): show <b> to @someone"),
    commit("fix: b", "Why.\n\nAllows: A studio can play sound.\n\nCo: x"),
    commit("refactor: c", "Allows: nothing new"),
  ]);
  assert.equal(
    notes,
    `### What it newly allows

- A studio can play sound.

### Added

- **web:** show &lt;b> to @\u200bsomeone (0123456)

### Fixed

- b (0123456)
`,
  );
  assert.equal(notesOf([commit("refactor: c")]), "Changes inside only.\n");
});
