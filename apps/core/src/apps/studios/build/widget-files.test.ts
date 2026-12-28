// The widgets a studio brings as files.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, test } from "vitest";
import { Problems } from "../problems.ts";
import { WidgetFiles } from "./widget-files.ts";

let base: string;
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-widget-files-"));
  await mkdir(join(base, "in/widgets"), { recursive: true });
  await writeFile(
    join(base, "in/widgets/bad.astro"),
    "---\nconst = 1;\n---\n<p>a</p>",
  );
  await writeFile(join(base, "outside.astro"), "<p>theirs</p>");
  await symlink(
    join(base, "outside.astro"),
    join(base, "in/widgets/link.astro"),
  );
});
afterAll(() => rm(base, { recursive: true, force: true }));

const studio = (folder: string, file: string, enabled = true) => ({
  ...{ folder, enabled, problems: new Problems() },
  manifest: {
    ...{ id: "mine", name: "Mine", api: 1 },
    widgets: [
      { id: "open", title: "Open", file },
      { id: "web", title: "Web" },
    ],
  },
});

test("the template's widget becomes a page", async () => {
  const at = studio(
    fileURLToPath(new URL("../template", import.meta.url)),
    "widgets/open.astro",
  );
  const files = new WidgetFiles(at);
  assert.match(await files.page("open", true), /Nothing open\./);
  assert.deepEqual([...at.problems.list], []);
  assert.equal(files.has("widgets/open.astro"), true);
  assert.equal(files.has("web/index.tsx"), false);
  const { version } = files;
  files.changed();
  assert.ok(files.version > version);
});

test("one with a mistake, or that leads out of the studio, says so in its card and to agents", async () => {
  for (const [file, why] of [
    ["widgets/bad.astro", /This widget is wrong/],
    ["widgets/link.astro", /outside the studio's folder/],
  ] as const) {
    const at = studio(join(base, "in"), file);
    const page = await new WidgetFiles(at).page("open", false);
    assert.match(page, why);
    assert.ok(!page.includes("theirs"));
    assert.equal(at.problems.list.length, 1);
  }
});

test("there is none for a studio that is off, or for a widget its web part draws", async () => {
  const at = studio(join(base, "in"), "widgets/bad.astro", false);
  await assert.rejects(new WidgetFiles(at).page("open", false), /No such/);
  const on = studio(join(base, "in"), "widgets/bad.astro");
  await assert.rejects(new WidgetFiles(on).page("web", false), /No such/);
});
