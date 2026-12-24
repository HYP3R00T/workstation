// Builds the page of a folder of source. What the folder holds was written by agents, and a build runs it, so it is
// built inside the fence, in a folder of its own, and Core then takes the plain files out to where no agent reaches.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { fenced } from "../fence/fence.ts";
import { withFile } from "../fence/guard.ts";

const LONG_MS = 15 * 60_000;
const MOST_FILES = 5_000;
const MOST_BYTES = 200 * 1024 * 1024;

/** Whether a folder holds Workstation's source. */
export const isSource = (folder: string): boolean =>
  ["apps/core/src/main.ts", "apps/web/vite.config.ts"].every((path) =>
    existsSync(join(folder, path)),
  );

function run(
  [program, ...args]: [string, ...string[]],
  cwd: string,
  folder: string,
  write: string[],
  signal: AbortSignal,
): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(...fenced(program, args, { folder, write }), {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: LONG_MS,
      signal,
    });
    let said = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data: Buffer) => {
        said = `${said}${data}`.slice(-8_000);
      });
    child.once("error", fail);
    child.once("close", (code) =>
      code === 0
        ? done()
        : fail(
            new Error(
              said.trim().split("\n").slice(-6).join("\n") ||
                `${program}: ${code}`,
            ),
          ),
    );
  });
}

/** Copies plain files and folders, never a link. */
async function takeOut(
  from: string,
  to: string,
  left = { files: MOST_FILES, bytes: MOST_BYTES },
): Promise<void> {
  await mkdir(to, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const [path, into] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) await takeOut(path, into, left);
    else if (entry.isFile()) {
      left.files -= 1;
      await withFile(path, false, async (steady) => {
        left.bytes -= (await stat(steady)).size;
        if (left.files < 0 || left.bytes < 0)
          throw new Error("The page is too large for a preview.");
        await copyFile(steady, into);
      });
    }
  }
}

/** Builds the page of `source` and puts it at `into`; `work` is a folder of its own to build in. */
export async function buildPage(
  source: string,
  work: string,
  into: string,
  signal: AbortSignal,
): Promise<void> {
  const web = join(source, "apps/web");
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true, mode: 0o700 });
  try {
    if (!existsSync(join(web, "node_modules")))
      await run(
        ["pnpm", "install", "--frozen-lockfile", "--prefer-offline"],
        source,
        source,
        [work],
        signal,
      );
    await run(
      [
        process.execPath,
        ...["node_modules/vite/bin/vite.js", "build"],
        ...["--outDir", work, "--emptyOutDir", "--logLevel", "warn"],
      ],
      web,
      source,
      [work],
      signal,
    );
    const next = `${into}.next`;
    await rm(next, { recursive: true, force: true });
    await takeOut(work, next);
    if (!existsSync(join(next, "index.html")))
      throw new Error("The build made no page.");
    await rm(into, { recursive: true, force: true });
    await rename(next, into);
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(`${into}.next`, { recursive: true, force: true });
  }
}
