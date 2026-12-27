import assert from "node:assert/strict";
import { test } from "vitest";
import {
  calledFor,
  compareVersions,
  type Level,
  newestOf,
  nextDev,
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

test("the next dev version goes on counting, or begins again after a stable version", () => {
  const next = (...released: string[]) =>
    versionText(nextDev(newestOf(released).newest));
  assert.equal(next(), "0.1.1-dev.1");
  assert.equal(next("v0.2.0-dev.9", "v0.2.0-dev.14", "other"), "0.2.0-dev.15");
  assert.equal(next("v0.2.0-dev.14", "v0.2.0"), "0.2.1-dev.1");
});

test("the notes say which number goes up", () => {
  const says = (last: string, ...headings: string[]) =>
    calledFor(
      headings.map((one) => `### ${one}\n\n- x`).join("\n"),
      version(last),
    );
  assert.equal(says("1.0.0", "Fixed", "Faster"), "patch");
  assert.equal(says("1.0.0", "Fixed", "Added"), "minor");
  assert.equal(says("1.0.0", "Added", "Breaking changes"), "major");
  assert.equal(says("0.2.0", "Breaking changes"), "minor");
});

test("a stable version is never lower than a dev version that is out", () => {
  const choices = (last: string, newest: string, level?: Level) =>
    stableChoices(version(last), version(newest), level).map(
      ({ level, version, suggested }) =>
        `${level} ${version}${suggested ? " suggested" : ""}`,
    );
  assert.deepEqual(choices("0.1.0", "0.1.1-dev.2"), [
    "patch 0.1.1 suggested",
    "minor 0.2.0",
    "major 1.0.0",
  ]);
  assert.deepEqual(choices("0.1.0", "0.1.1-dev.2", "minor"), [
    "patch 0.1.1",
    "minor 0.2.0 suggested",
    "major 1.0.0",
  ]);
  assert.deepEqual(choices("0.1.0", "0.2.0-dev.9"), [
    "minor 0.2.0 suggested",
    "major 1.0.0",
  ]);
  assert.deepEqual(choices("0.2.0", "0.2.0-dev.9"), []);
  assert.deepEqual(choices("1.0.0", "0.2.0-dev.9"), []);
});
