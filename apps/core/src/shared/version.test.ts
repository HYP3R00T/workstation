import assert from "node:assert/strict";
import { test } from "vitest";
import {
  compareVersions,
  readVersion,
  stableChoices,
  type Version,
  versionText,
} from "./version.ts";

const version = (text: string) => readVersion(text) as Version;

test("versions are read and put in order, a dev version before what it leads to", () => {
  const order = ["0.2.0-dev.2", "0.2.0-dev.10", "0.2.0", "0.2.1-dev.1"];
  assert.deepEqual(
    [...order].reverse().map(version).sort(compareVersions).map(versionText),
    order,
  );
  for (const not of ["", "v1.0.0", "1.0", "1.0.0-beta.1", "1.0.0/../x"])
    assert.equal(readVersion(not), undefined);
});

test("a stable version is never lower than a dev version that is out", () => {
  const choices = (last: string, newest: string) =>
    stableChoices(version(last), version(newest)).map(
      ({ level, version, suggested }) =>
        `${level} ${version}${suggested ? " suggested" : ""}`,
    );
  assert.deepEqual(choices("0.1.0", "0.1.1-dev.2"), [
    "patch 0.1.1 suggested",
    "minor 0.2.0",
    "major 1.0.0",
  ]);
  assert.deepEqual(choices("0.1.0", "0.2.0-dev.9"), [
    "minor 0.2.0 suggested",
    "major 1.0.0",
  ]);
  assert.deepEqual(choices("0.2.0", "0.2.0-dev.9"), []);
  assert.deepEqual(choices("1.0.0", "0.2.0-dev.9"), []);
});
