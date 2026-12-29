// A backup against what it was made of: every file by its hash, with modes and links, and the databases. And one that
// fails midway leaves nothing.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, test } from "vitest";
import { dataFolderAt, resolveHome } from "../../base/storage/home.ts";
import { makeBackup } from "./backup.ts";
import { PIECE } from "./gzip.ts";
import { prepareRestore } from "./restore.ts";

const base = mkdtempSync(join(tmpdir(), "ws-whole-"));
const home = resolveHome(join(base, "machine"));
const data = dataFolderAt(join(base, "mine", "Workstation"));
const files = join(data.root, "projects/one");
const into = join(base, "backups");

const put = (name: string, content: string | Buffer, mode = 0o644) => {
  const path = join(files, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, mode);
};
/** Everything below a folder: its kind and mode, with a file's hash or where a link leads. */
const contents = (root: string) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .sort()
    .map((name) => {
      const path = join(root, name);
      const info = lstatSync(path);
      const mode = (info.mode & 0o777).toString(8);
      if (info.isSymbolicLink()) return `${name} -> ${readlinkSync(path)}`;
      if (info.isDirectory()) return `${name}/`;
      const hash = createHash("sha256")
        .update(readFileSync(path))
        .digest("hex");
      return `${name} ${mode} ${hash}`;
    });
const rows = () => {
  const db = new DatabaseSync(data.durable, { readOnly: true });
  try {
    return db.prepare("SELECT * FROM t ORDER BY a").all();
  } finally {
    db.close();
  }
};

beforeAll(() => {
  mkdirSync(home.core, { recursive: true });
  put("large.bin", randomBytes(5 * PIECE + 3));
  put("lines.txt", "the same line\n".repeat(200_000));
  put("none", "");
  put("run.sh", "#!/bin/sh\n", 0o755);
  put("mine only", "private", 0o600);
  for (let i = 0; i < 300; i++) put(`many/${i % 7}/${i}.txt`, `file ${i}`);
  mkdirSync(join(files, "empty"));
  symlinkSync("run.sh", join(files, "link"));
  symlinkSync("nowhere", join(files, "broken link"));
  mkdirSync(dirname(data.durable), { recursive: true });
  const db = new DatabaseSync(data.durable);
  db.exec("CREATE TABLE t(a INTEGER PRIMARY KEY, b)");
  const add = db.prepare("INSERT INTO t(b) VALUES (?)");
  for (let i = 0; i < 500; i++) add.run(randomBytes(4000));
  db.close();
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

test("every file, mode, link and row comes back", async () => {
  const was = contents(files);
  const had = rows();
  for (const kind of [undefined, "update"] as const) {
    const file = await makeBackup({ home, data, into, kind });
    rmSync(data.root, { recursive: true });
    mkdirSync(data.root);
    await (await prepareRestore(file, home, data)).swap();
    assert.deepEqual(contents(files), was);
    assert.deepEqual(rows(), had);
  }
});

test("one that cannot be written to its end leaves nothing", () => {
  const url = (path: string) =>
    JSON.stringify(new URL(path, import.meta.url).href);
  const full = join(base, "full");
  // No file larger than 2 MB, as on a disk that fills up midway: the write fails, not the program.
  const run = () =>
    execFileSync(
      "bash",
      [
        "-c",
        'trap "" XFSZ; ulimit -f 2048; exec "$0" --input-type=module -e "$1"',
        process.execPath,
        `import { makeBackup } from ${url("./backup.ts")};
         import { dataFolderAt, resolveHome } from ${url("../../base/storage/home.ts")};
         await makeBackup({ home: resolveHome(${JSON.stringify(home.root)}),
           data: dataFolderAt(${JSON.stringify(data.root)}), into: ${JSON.stringify(full)} });`,
      ],
      { cwd: fileURLToPath(new URL(".", import.meta.url)), stdio: "pipe" },
    );
  // The store is copied before, so it has to fit.
  const db = new DatabaseSync(data.durable);
  db.exec("DELETE FROM t WHERE a > 10; VACUUM");
  db.close();
  assert.throws(run, /EFBIG/);
  assert.deepEqual(readdirSync(full), []);
});

test("one that tar cannot make leaves nothing, and says why", async () => {
  const failed = join(base, "failed");
  // tar finds no such folder: the copy of what is in it went.
  const gone = dataFolderAt(join(base, "gone", "Workstation"));
  mkdirSync(gone.root, { recursive: true });
  writeFileSync(join(gone.root, "x"), "x");
  const making = makeBackup({
    home,
    data: gone,
    into: failed,
    get now() {
      rmSync(dirname(gone.root), { recursive: true });
      return new Date();
    },
  });
  await assert.rejects(making, /tar: .*No such file/);
  assert.deepEqual(readdirSync(failed), []);
});
