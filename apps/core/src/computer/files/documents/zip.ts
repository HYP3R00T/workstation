// The files inside a zip archive, which is what Office and OpenDocument files are: read from its directory, one at a
// time, and never more than a set size, so a small file cannot unpack into a huge one.
import { inflateRawSync } from "node:zlib";

const DIRECTORY_END = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
/** The most one file may unpack to. */
const MOST_BYTES = 64 * 1024 * 1024;

export type Zip = {
  names: readonly string[];
  /** A file's text, or undefined when the archive has none of that name. */
  text: (name: string) => string | undefined;
};

export function openZip(bytes: Uint8Array): Zip {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The directory's end is the last record, before a comment of at most 64 KB.
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== DIRECTORY_END) end -= 1;
  if (end < 0)
    throw new Error("The file is damaged or not what its name says.");
  const entries = new Map<
    string,
    { method: number; size: number; at: number }
  >();
  let at = data.readUInt32LE(end + 16);
  for (let left = data.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (data.readUInt32LE(at) !== DIRECTORY_ENTRY) break;
    const [name, extra, comment] = [28, 30, 32].map((offset) =>
      data.readUInt16LE(at + offset),
    ) as [number, number, number];
    entries.set(data.toString("utf8", at + 46, at + 46 + name), {
      method: data.readUInt16LE(at + 10),
      size: data.readUInt32LE(at + 20),
      at: data.readUInt32LE(at + 42),
    });
    at += 46 + name + extra + comment;
  }
  return {
    names: [...entries.keys()],
    text: (name) => {
      const entry = entries.get(name);
      if (entry === undefined) return undefined;
      const start =
        entry.at +
        30 +
        data.readUInt16LE(entry.at + 26) +
        data.readUInt16LE(entry.at + 28);
      const packed = data.subarray(start, start + entry.size);
      return (
        entry.method === 0
          ? packed
          : inflateRawSync(packed, { maxOutputLength: MOST_BYTES })
      ).toString("utf8");
    },
  };
}
