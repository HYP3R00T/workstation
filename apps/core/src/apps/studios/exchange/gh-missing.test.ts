// A studio that names `gh` where the system has none, and one lies in a folder of the owner's: that one is not started,
// the studio gets no sign-in, and what is missing is said.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test, vi } from "vitest";
import { readStudio } from "../manifest.ts";
import { environmentFor } from "./asks.ts";

vi.mock("../../../base/shared/system-programs.ts", () => ({
  systemProgram: () => undefined,
}));

const path = process.env.PATH;
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "ws-gh-"));
  await writeFile(
    join(folder, "gh"),
    `#!/bin/sh\ntouch ${folder}/ran\necho planted\n`,
    { mode: 0o755 },
  );
  await writeFile(
    join(folder, "studio.json"),
    '{ "id": "asks", "name": "Asks", "api": 1, "programs": ["gh", "sh"] }',
  );
  process.env.PATH = `${folder}:${path}`;
});
afterAll(async () => {
  process.env.PATH = path;
  await rm(folder, { recursive: true, force: true });
});

test("a gh of the owner's own is not asked for the sign-in", async () => {
  const env = await environmentFor({
    folders: [],
    network: [],
    programs: ["gh"],
    agents: false,
  });
  assert.equal(env.GH_TOKEN, undefined);
  assert.equal(existsSync(join(folder, "ran")), false);
});

test("it is named as missing, with where it has to be", async () => {
  assert.deepEqual((await readStudio(folder))?.missing, [
    "gh (it has to be installed system-wide)",
  ]);
});
