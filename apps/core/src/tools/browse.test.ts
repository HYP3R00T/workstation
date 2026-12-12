// list_files and search_files stay inside the project's folders, also through links.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { listTool, projectFolders, searchTool } from "./browse.ts";

const api = { conversationId: 1 } as never;
const run = async (tool: typeof listTool | typeof searchTool, args: object) => {
  const result = await (
    tool.execute as (
      a: object,
      b: never,
      c: never,
    ) => Promise<{
      output: { text: string }[];
      isError?: boolean;
    }>
  )(args, api, undefined as never);
  return { text: result.output[0]?.text ?? "", error: result.isError === true };
};

describe("browse tools", async () => {
  const base = await mkdtemp(join(tmpdir(), "browse-"));
  const folder = join(base, "project");
  const outside = join(base, "secret");
  await mkdir(join(folder, "src"), { recursive: true });
  await mkdir(join(folder, "node_modules"), { recursive: true });
  await mkdir(outside);
  await writeFile(
    join(folder, "src", "a.ts"),
    "const heron = 1;\n// TODO fix\n",
  );
  await writeFile(join(folder, "node_modules", "b.ts"), "TODO skipped\n");
  await writeFile(join(outside, "key.txt"), "TODO secret\n");
  await symlink(outside, join(folder, "link"));
  projectFolders.lookup = () => [folder];

  test("list shows a folder, folders with a slash", async () => {
    const root = await run(listTool, {});
    assert.match(root.text, /src\//);
    assert.equal((await run(listTool, { path: "src" })).text, "a.ts");
  });

  test("a path or a link that leaves the folder is refused", async () => {
    assert.ok((await run(listTool, { path: ".." })).error);
    assert.ok((await run(listTool, { path: outside })).error);
    assert.ok((await run(listTool, { path: "link" })).error);
    assert.ok((await run(searchTool, { pattern: "TODO", path: "link" })).error);
  });

  test("search finds lines with path and number, and skips node_modules and links", async () => {
    const found = await run(searchTool, { pattern: "todo" });
    assert.equal(found.text, "src/a.ts:2: // TODO fix");
    assert.equal(
      (await run(searchTool, { pattern: "nothing-here" })).text,
      "No matches.",
    );
    assert.ok((await run(searchTool, { pattern: "(" })).error);
  });
});
