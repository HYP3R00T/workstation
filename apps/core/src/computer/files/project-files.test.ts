import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import {
  projectFilePath,
  readProjectFile,
  relativeTo,
} from "./project-files.ts";

describe("project files", () => {
  let home: string;
  let folder: string;
  let outside: string;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "files-"));
    folder = join(home, "site");
    outside = join(home, "secret.txt");
    await mkdir(join(folder, "out"), { recursive: true });
    await writeFile(join(folder, "out", "brief.html"), "<p>hi</p>");
    await writeFile(join(folder, "notes.md"), "# Notes");
    await writeFile(outside, "do not read");
    await symlink(outside, join(folder, "link.txt"));
  });
  afterAll(() => rm(home, { recursive: true, force: true }));

  test("relative and absolute paths inside the folder resolve; others do not", () => {
    assert.equal(relativeTo(folder, "out/brief.html"), "out/brief.html");
    assert.equal(
      relativeTo(folder, join(folder, "out", "brief.html")),
      "out/brief.html",
    );
    assert.equal(relativeTo(folder, "../secret.txt"), undefined);
    assert.equal(relativeTo(folder, outside), undefined);
    assert.equal(relativeTo(folder, "out/../../secret.txt"), undefined);
  });

  test("a file is read as text", async () => {
    const file = await readProjectFile([folder], "notes.md");
    assert.equal(file?.kind, "text");
    assert.equal(file?.text, "# Notes");
  });

  test("nothing outside the folder is read, links included", async () => {
    assert.equal(await readProjectFile([folder], "../secret.txt"), undefined);
    assert.equal(await readProjectFile([folder], outside), undefined);
    assert.equal(await readProjectFile([folder], "link.txt"), undefined);
    assert.equal(await projectFilePath([folder], "link.txt"), undefined);
  });

  test("the second folder of a project is searched too", async () => {
    const other = join(home, "other");
    await mkdir(other);
    await writeFile(join(other, "x.txt"), "x");
    assert.equal((await readProjectFile([folder, other], "x.txt"))?.text, "x");
  });
});
