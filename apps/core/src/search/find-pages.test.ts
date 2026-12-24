// The owner's search box in notes and documents.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { FoundPage, Project } from "@workstation/protocol";
import { scriptedCore } from "../testing/scripted-core.ts";

test("the search box finds notes and documents by name and by content, and reads only those", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ws-pages-"));
  const outside = await mkdtemp(join(tmpdir(), "ws-outside-"));
  const s = await scriptedCore({ adminMode: "full" });
  try {
    await mkdir(join(folder, "docs"));
    await writeFile(join(folder, "docs", "roadmap.md"), "# Plan\n\nFirst.\n");
    await writeFile(
      join(folder, "docs", "beds.md"),
      `# Beds\n\n${"Nothing here. ".repeat(120)}\n\n## Where\n\nThe zebra grass goes north.\n\n## Again\n\nZebra.\n`,
    );
    await writeFile(join(folder, "code.ts"), "// zebra\n");
    await writeFile(join(outside, "other.md"), "zebra");
    await symlink(join(outside, "other.md"), join(folder, "link.md"));
    await s.request<Project>("POST", "/api/projects", {
      name: "Garden",
      folders: [folder],
    });
    const find = async (q: string) =>
      (
        await s.request<{ found: FoundPage[] }>(
          "GET",
          `/api/search/pages?q=${q}`,
        )
      ).body.found;

    // A word half typed, once for each file, at the best place in it.
    const [beds, ...more] = await find("zeb");
    assert.deepEqual(more, []);
    assert.equal(beds?.name, "beds.md");
    assert.equal(beds?.project, "Garden");
    assert.match(beds?.snippet ?? "", /«zebra»/i);
    assert.deepEqual(
      (await find("roadm")).map(({ name, snippet }) => [name, snippet]),
      [["roadmap.md", ""]],
    );
    assert.deepEqual(await find("%20"), []);

    const page = (path: string) =>
      s.request<{ text?: string }>(
        "GET",
        `/api/search/page?path=${encodeURIComponent(path)}`,
      );
    assert.match((await page(beds?.path ?? "")).body.text ?? "", /goes north/);
    for (const path of [
      join(folder, "code.ts"),
      join(folder, "link.md"),
      join(folder, "..", "x.md"),
      join(outside, "other.md"),
    ])
      assert.equal((await page(path)).status, 404, path);
  } finally {
    await s.close();
    for (const one of [folder, outside])
      await rm(one, { recursive: true, force: true });
  }
});
