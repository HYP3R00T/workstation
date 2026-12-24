// The larger parts in a studio's screens: they stay out of its bundle, and a wrong name is told at once.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { buildWeb } from "./build.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "parts-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

test("a screen takes a part from the app, by a name the frame looks for", async () => {
  await writeFile(
    join(folder, "good.tsx"),
    `import { Board } from "@workstation/parts/board";
export default () => <Board columns={[]} cards={[]} onMove={() => {}} />;`,
  );
  const code = await buildWeb("mine", folder, "good.tsx");
  assert.ok(code.includes('__workstationShared["@workstation/parts/board"]'));
  assert.ok(code.length < 1500, "the part itself is not in it");
});

test("a part that does not exist is a build error with the names there are", async () => {
  for (const name of ["@workstation/parts/bord", "@workstation/parts"]) {
    await writeFile(
      join(folder, "bad.tsx"),
      `import { Board } from "${name}";\nexport default () => <Board />;`,
    );
    await assert.rejects(
      buildWeb("mine", folder, "bad.tsx"),
      /There is no part .*@workstation\/parts\/board/s,
    );
  }
});
