// What a reader of another program's conversations gives, and what every reader does alike: walk folders without following
// links, read long files line by line, and take out what the program added to the owner's words.
import type { Dirent, Stats } from "node:fs";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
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

/**
 * The lines of a file that pass a first look at their beginning, each with its number from 1. One that is no JSON is
 * passed over, and what can be read of a damaged file is given.
 */
export async function* lines(
  path: string,
  look: (line: string) => boolean = () => true,
): AsyncGenerator<{ line: Line; number: number }> {
  const file = createReadStream(path);
  const text = path.endsWith(".zst")
    ? file.on("error", () => text.destroy()).pipe(createZstdDecompress())
    : file;
  const reading = createInterface({ input: text, crlfDelay: Infinity });
  let number = 0;
  try {
    for await (const line of reading) {
      number += 1;
      if (!look(line)) continue;
      try {
        yield { line: record(JSON.parse(line)), number };
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
  } catch (error) {
    // Cut off in the middle, or gone meanwhile.
    if ((error as NodeJS.ErrnoException).code === undefined) throw error;
  } finally {
    reading.close();
    file.destroy();
  }
}

/** Keeps what is known of a file's beginning, which does not change. */
export function remembered<T>(
  read: (path: string) => Promise<T>,
): (path: string) => Promise<T> {
  const known = new Map<string, Promise<T>>();
  return (path) => {
    const there = known.get(path);
    if (there !== undefined) return there;
    const made = read(path);
    known.set(path, made);
    return made;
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
