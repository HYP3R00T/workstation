// scripts/pi.ts, which the pi upgrade routine (docs/pi-upgrades.md) runs: which versions it reports, and the pins.
import assert from "node:assert/strict";
import { test } from "node:test";
import { part, repin, versionsBetween } from "../../../../scripts/pi.ts";

const LOG = `# Changelog

## [1.11.0] - 2026-12-21

### Breaking Changes

- one

### Added

- two

## [1.10.0] - 2026-12-11

## [1.9.0] - 2026-12-09

- three
`;

test("only versions after the one in use, up to the one asked for", () => {
  const versions = (from: string, to: string) =>
    versionsBetween(LOG, from, to).map((item) => item.version);
  assert.deepEqual(versions("1.9.0", "1.11.0"), ["1.11.0", "1.10.0"]);
  assert.deepEqual(versions("1.8.0", "1.10.0"), ["1.10.0", "1.9.0"]);
  assert.deepEqual(versions("1.11.0", "1.11.0"), []);
  const [newest] = versionsBetween(LOG, "1.10.0", "1.11.0");
  assert.equal(part(newest?.text ?? "", "Breaking Changes"), "- one");
  assert.equal(part(newest?.text ?? "", "Fixed"), "");
});

test("every pi pin moves, and nothing else", () => {
  assert.equal(
    repin(
      '"@earendil-works/pi-ai": "1.11.0", "other": "1.11.0"\n- "@earendil-works/pi-ai@1.11.0"',
      "1.11.0",
      "1.12.0",
    ),
    '"@earendil-works/pi-ai": "1.12.0", "other": "1.11.0"\n- "@earendil-works/pi-ai@1.12.0"',
  );
});
