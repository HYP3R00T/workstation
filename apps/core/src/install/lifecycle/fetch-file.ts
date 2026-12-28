// Getting a file that is named with its checksum: a part of a release, or one that was made here.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import type { Download } from "../../base/storage/app.ts";

export type Report = (step: string, done?: number, total?: number) => void;

async function checksum(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/** Gets a file, and throws when it is not the one that was meant. Gives where it is: `into`, or its own place here. */
export async function fetchFile(
  from: Pick<Download, "url" | "sha256">,
  into: string,
  report: Report = () => {},
): Promise<string> {
  const url = new URL(from.url);
  if (url.protocol === "file:") {
    if ((await checksum(fileURLToPath(url))) === from.sha256)
      return fileURLToPath(url);
    throw new Error("The file is not the one that was made.");
  }
  if (url.protocol !== "https:") throw new Error(`No download from ${url}.`);
  const answer = await fetch(url);
  if (!answer.ok || answer.body === null)
    throw new Error(`The download did not come (${answer.status}).`);
  const total = Number(answer.headers.get("content-length")) || undefined;
  let done = 0;
  await pipeline(
    Readable.fromWeb(answer.body as Parameters<typeof Readable.fromWeb>[0]),
    new Transform({
      transform(chunk: Buffer, _encoding, next) {
        done += chunk.length;
        report("download", done, total);
        next(null, chunk);
      },
    }),
    createWriteStream(into, { mode: 0o600 }),
  );
  if ((await checksum(into)) !== from.sha256)
    throw new Error("The download is not the file that was meant.");
  return into;
}
