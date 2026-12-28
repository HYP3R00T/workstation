// Installs Workstation on a computer that has none, as docs/designs/parts.md says: gets the package that belongs with
// this app, checks that it is that one, unpacks it, and lets its own command do the rest.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { apart, run, type Step } from "./command.ts";

/** `core.json` beside the app's program: the package it installs. The checksum came with the app, not from the address. */
export type CorePackage = { url: string; sha256: string; size: number };

/** Gets the file into `into` and throws unless it is the one that was meant. */
export async function get(
  from: CorePackage,
  into: string,
  onStep: (step: Step) => void,
): Promise<void> {
  const url = new URL(from.url);
  let body: Readable;
  if (url.protocol === "file:") body = createReadStream(fileURLToPath(url));
  else if (url.protocol === "https:") {
    const answer = await fetch(url).catch(() => undefined);
    if (answer === undefined)
      throw new Error(
        "The download did not start. Check the internet connection, then try again.",
      );
    if (!answer.ok || answer.body === null)
      throw new Error(
        `The download did not come (${answer.status}). Try again later.`,
      );
    body = Readable.fromWeb(answer.body as never);
  } else throw new Error(`Workstation cannot be got from ${url.protocol}`);
  const hash = createHash("sha256");
  let done = 0;
  await pipeline(
    body,
    new Transform({
      transform(chunk: Buffer, _encoding, next) {
        hash.update(chunk);
        done += chunk.length;
        onStep({ step: "download", done, total: from.size });
        // Never more than was meant: an address that sends without end would fill the disk.
        next(
          done > from.size ? new Error("The download is too long.") : null,
          chunk,
        );
      },
    }),
    createWriteStream(into, { mode: 0o600 }),
  );
  if (hash.digest("hex") !== from.sha256)
    throw new Error(
      "The download is not the file that was meant, so nothing was installed. Try again; if it stays so, get this app anew.",
    );
}

const unpack = (file: string, into: string) =>
  new Promise<void>((done, fail) => {
    spawn(
      "/usr/bin/tar",
      [
        ...["-xzf", file, "-C", into, "--strip-components=1"],
        ...["--no-same-owner", "--no-same-permissions"],
      ],
      { stdio: "ignore" },
    )
      .once("error", fail)
      .once("exit", (code) =>
        code === 0
          ? done()
          : fail(
              new Error(
                "The download could not be unpacked. Is there room on the disk?",
              ),
            ),
      );
  });

/** `tmp` must be a folder no other program writes to: what is unpacked there runs. */
export async function install(
  from: CorePackage,
  tmp: string,
  onStep: (step: Step) => void,
): Promise<void> {
  await mkdir(tmp, { recursive: true, mode: 0o700 });
  const work = await mkdtemp(join(tmp, "install-"));
  try {
    const file = join(work, "package.tar.gz");
    await get(from, file, onStep);
    onStep({ step: "unpack" });
    const folder = join(work, "package");
    await mkdir(folder);
    await unpack(file, folder);
    const program = join(folder, "bin", "workstation");
    await run(...(await apart(program, ["install"])), onStep);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
