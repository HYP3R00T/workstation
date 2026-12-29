// What a reader of another program's conversations gives, and what every reader does alike: walk folders without following
// links, read long files line by line, and take out what the program added to the owner's words.
import type { Dirent, Stats } from "node:fs";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createZstdDecompress } from "node:zlib";
import type { OtherProgram } from "@workstation/protocol/settings";

/** One conversation, as its reader finds it without reading it through. */
export type Talk = {
  program: OtherProgram;
  /** The program's own name for it. */
  id: string;
  path: string;
  startedAt: number;
  changedAt: number;
  folder?: string | undefined;
  title?: string | undefined;
};

export type Said = {
  who: "owner" | "agent";
  at: number;
  text: string;
  /** Where it is in the conversation. */
  place: string;
};

export type Reader = {
  program: OtherProgram;
  /** Whether the program kept anything here. */
  there(): Promise<boolean>;
  /** The conversations of the owner's that changed after a moment, in any order. */
  talks(since: number): Promise<Talk[]>;
  /** What was said in one, oldest first. */
  said(talk: Talk): AsyncIterable<Said>;
};

/** A line as a reader sees it: whatever the program wrote there. */
export type Line = Record<string, unknown>;

export const record = (value: unknown): Line =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Line)
    : {};

export const string = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

export const moment = (value: unknown): number =>
  typeof value === "number" ? value : Date.parse(string(value) ?? "") || 0;

/** The text of a message's parts, without images and calls. */
export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map(record)
    .filter(({ type }) => /^(text|input_text|output_text)$/i.test(String(type)))
    .map(({ text }) => string(text) ?? "")
    .join("\n");
}

const entries = (folder: string): Promise<Dirent[]> =>
  readdir(folder, { withFileTypes: true }).catch(() => []);

export type Found = { path: string; name: string; stats: Stats };

/** The files below a folder, as deep as said, that changed after a moment. A link is left alone, wherever it leads. */
export async function files(
  folder: string,
  depth: number,
  wanted: (name: string) => boolean,
  since = 0,
): Promise<Found[]> {
  const found: Found[] = [];
  for (const entry of await entries(folder)) {
    const path = join(folder, entry.name);
    if (entry.isDirectory() && depth > 0)
      found.push(...(await files(path, depth - 1, wanted, since)));
    else if (entry.isFile() && wanted(entry.name)) {
      const stats = await lstat(path).catch(() => undefined);
      if (stats?.isFile() && stats.mtimeMs > since)
        found.push({ path, name: entry.name, stats });
    }
  }
  return found;
}

/** Whether a folder is there with something in it. */
export const holds = async (folder: string): Promise<boolean> =>
  (await entries(folder)).length > 0;

/** A longer line holds pictures or a tool's output, not what somebody wrote. */
const LONGEST_LINE = 64_000_000;
const NEWLINE = 10;

/**
 * The lines of a file that pass a first look, each with its number from 1. One that is no JSON is passed over, and what
 * can be read of a damaged file is given. It looks at the bytes, as most of a long file is not what anybody said.
 */
export async function* lines(
  path: string,
  look: (line: Buffer) => boolean = () => true,
): AsyncGenerator<{ line: Line; number: number }> {
  const file = createReadStream(path, { highWaterMark: 256 * 1024 });
  const bytes = path.endsWith(".zst")
    ? file.on("error", () => bytes.destroy()).pipe(createZstdDecompress())
    : file;
  let number = 0;
  // The line that is not at its end yet, in parts.
  let parts: Buffer[] = [];
  let length = 0;
  const add = (part: Buffer) => {
    length += part.length;
    if (length <= LONGEST_LINE) parts.push(part);
    else parts = [];
  };
  function* whole(): Generator<{ line: Line; number: number }> {
    const line = parts.length === 1 ? parts[0] : Buffer.concat(parts);
    parts = [];
    length = 0;
    number += 1;
    if (line === undefined || line.length === 0 || !look(line)) return;
    try {
      yield { line: record(JSON.parse(line.toString())), number };
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  try {
    for await (const chunk of bytes as AsyncIterable<Buffer>) {
      let from = 0;
      for (
        let end = chunk.indexOf(NEWLINE);
        end !== -1;
        end = chunk.indexOf(NEWLINE, from)
      ) {
        add(chunk.subarray(from, end));
        yield* whole();
        from = end + 1;
      }
      if (from < chunk.length) add(chunk.subarray(from));
    }
    if (length > 0) yield* whole();
  } catch (error) {
    // Cut off in the middle, or gone meanwhile.
    if ((error as NodeJS.ErrnoException).errno === undefined) throw error;
  } finally {
    bytes.destroy();
    file.destroy();
  }
}

/** So many files are open at a time. */
const AT_ONCE = 16;

/** Does the same for each, a few at a time, and keeps their order. */
export async function each<T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const done: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < items.length) {
        const at = next;
        next += 1;
        done[at] = await run(items[at] as T);
      }
    }),
  );
  return done;
}

/** Keeps what is known of a file's beginning, which does not change. One whose beginning is not there yet is asked again. */
export function remembered<T>(
  read: (path: string) => Promise<T | undefined>,
): (path: string) => Promise<T | undefined> {
  const known = new Map<string, T>();
  return async (path) => {
    const there = known.get(path) ?? (await read(path));
    if (there !== undefined) known.set(path, there);
    return there;
  };
}

/** Takes blocks in tags of these names out of a text. */
export const without = (text: string, tags: readonly string[]): string =>
  tags
    .reduce(
      (left, tag) =>
        left.replace(
          new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, "g"),
          "",
        ),
      text,
    )
    .trim();
