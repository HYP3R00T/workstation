// Compressing one stream on several processor cores into one ordinary .gz file, which any gzip reads. The stream is cut
// into pieces, each compressed by itself on Node's thread pool, and written in their order as one gzip member. One
// member and not one for each piece: its end holds the length and checksum of all, so a file cut short anywhere is
// seen to be damaged.
import { createWriteStream } from "node:fs";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { constants, crc32, deflateRaw } from "node:zlib";

const deflate = promisify(deflateRaw);

/** Large enough that starting anew with each costs next to nothing in size. */
export const PIECE = 1024 * 1024;
/** Deflate, no name and no time in it, made on Unix. */
const HEAD = Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]);
/** An empty last block: the pieces before it all say that more comes. */
const LAST = Buffer.from([3, 0]);

async function* pieces(from: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  let parts: Buffer[] = [];
  let size = 0;
  for await (const part of from) {
    parts.push(part);
    size += part.length;
    if (size < PIECE) continue;
    yield Buffer.concat(parts);
    parts = [];
    size = 0;
  }
  if (size > 0) yield Buffer.concat(parts);
}

async function* compressed(
  from: AsyncIterable<Buffer>,
  atOnce: number,
): AsyncGenerator<Buffer> {
  yield HEAD;
  let sum = 0;
  let length = 0;
  const running: Promise<Buffer>[] = [];
  for await (const piece of pieces(from)) {
    sum = crc32(piece, sum);
    length += piece.length;
    const one = deflate(piece, {
      // Ends at a whole byte, so that the next can follow.
      finishFlush: constants.Z_SYNC_FLUSH,
    });
    // One that fails is seen when its turn comes, or never when something else failed first.
    one.catch(() => undefined);
    running.push(one);
    if (running.length >= atOnce) yield (await running.shift()) as Buffer;
  }
  for (const one of running) yield await one;
  const end = Buffer.alloc(8);
  end.writeUInt32LE(sum, 0);
  // The format keeps the length modulo 4 GB.
  end.writeUInt32LE(length % 2 ** 32, 4);
  yield Buffer.concat([LAST, end]);
}

/** Writes `from` compressed to the new file `to`, with no more than `atOnce` pieces under way. */
export async function gzipTo(
  from: Readable,
  to: string,
  atOnce: number,
): Promise<void> {
  await pipeline(
    from,
    (source: AsyncIterable<Buffer>) => compressed(source, atOnce),
    createWriteStream(to, { flags: "wx", mode: 0o600 }),
  );
}
