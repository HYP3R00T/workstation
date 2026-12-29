import assert from "node:assert/strict";
import { test } from "vitest";
import { compareVersions, readVersion, type Version } from "./version.ts";

const version = (text: string) => readVersion(text) as Version;

test("versions are read and put in order, a dev version before what it leads to", () => {
  const order = ["0.2.0-dev.2", "0.2.0-dev.10", "0.2.0", "0.2.1-dev.0"];
  assert.deepEqual(
    [...order]
      .reverse()
      .sort((a, b) => compareVersions(version(a), version(b))),
    order,
  );
  for (const not of ["", "v1.0.0", "1.0", "1.0.0-beta.1", "1.0.0/../x"])
    assert.equal(readVersion(not), undefined);
});
