// The conversations of all other programs together: listed, searched, read, and given piece by piece to a reader that
// comes back for what is new. It only reads.
import { homedir } from "node:os";
import { join } from "node:path";
import type { OtherProgram } from "@workstation/protocol/settings";
import { antigravity } from "./antigravity.ts";
import { claudeCode } from "./claude-code.ts";
import { codex } from "./codex.ts";
import { exported } from "./exports.ts";
import { pi } from "./pi.ts";
import type { Reader, Said, Talk } from "./reader.ts";

export type Heard = Said & { talk: Talk };

export type Wish = {
  programs: readonly OtherProgram[];
  /** Part of the folder's path. */
  folder?: string | undefined;
  since?: number | undefined;
  until?: number | undefined;
};

/** A search ends after this long, with what it found, and says how far back it came. */
const SEARCH_MS = 20_000;
/** A text as long as this that comes a second time is a copy: a thread that went on from another repeats its messages. */
const COPY_FROM = 60;
/** What was said this shortly ago waits: another program may still be writing something from before it. */
const SETTLED_MS = 5000;

/** Where each program keeps its conversations, for one owner. */
export function readersFor(
  imports: string,
  userHome = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): Reader[] {
  // Another home folder has places of its own, also when this process was given one by name.
  const at = (name: string, usual: string) =>
    (userHome === homedir() ? env[name] : undefined) ?? join(userHome, usual);
  return [
    codex(at("CODEX_HOME", ".codex")),
    claudeCode(at("CLAUDE_CONFIG_DIR", ".claude")),
    pi(at("PI_CODING_AGENT_DIR", ".pi/agent")),
    antigravity(join(userHome, ".gemini")),
    exported("claude", imports),
    exported("chatgpt", imports),
  ];
}

/** Tells copies apart from what was said for the first time. */
function firstTime(): (said: Said) => boolean {
  const seen = new Set<string>();
  return ({ text, at }) => {
    const key = text.length >= COPY_FROM ? text : `${at} ${text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
}

export class OtherPrograms {
  readonly #readers: readonly Reader[];
  /** When the owner last said something in a conversation, as it was when it was read to its end. */
  readonly #last = new Map<string, { changedAt: number; at: number }>();

  constructor(readers: readonly Reader[]) {
    this.#readers = readers;
  }

  /** The programs that kept something here. */
  async there(): Promise<OtherProgram[]> {
    const found = await Promise.all(this.#readers.map((one) => one.there()));
    return this.#readers
      .filter((_, at) => found[at])
      .map(({ program }) => program);
  }

  /** Where the conversations since a moment were held, and when each was last gone on with. */
  places(since: number): Promise<Pick<Talk, "folder" | "changedAt">[]> {
    const programs = this.#readers.map(({ program }) => program);
    return this.#talks({ programs, since });
  }

  async #talks({ programs, folder, since = 0, until }: Wish): Promise<Talk[]> {
    const all = await Promise.all(
      this.#readers
        .filter(({ program }) => programs.includes(program))
        .map((reader) => reader.talks(since)),
    );
    const part = folder?.toLowerCase();
    return all
      .flat()
      .filter(
        (talk) =>
          (until === undefined || talk.startedAt <= until) &&
          (part === undefined || talk.folder?.toLowerCase().includes(part)),
      );
  }

  #said(talk: Talk): AsyncIterable<Said> {
    const reader = this.#readers.find(
      ({ program }) => program === talk.program,
    );
    if (reader === undefined) throw new Error(`No reader for ${talk.program}.`);
    return reader.said(talk);
  }

  /** The newest conversations in which the owner said something, each with the first thing they said. */
  async list(
    wish: Wish,
    most: number,
  ): Promise<{ talks: { talk: Talk; first: Said }[]; more: boolean }> {
    const talks: { talk: Talk; first: Said }[] = [];
    const newest = (await this.#talks(wish)).sort(
      (a, b) => b.changedAt - a.changedAt,
    );
    for (const talk of newest) {
      if (talks.length === most) return { talks, more: true };
      for await (const first of this.#said(talk))
        if (first.who === "owner") {
          talks.push({ talk, first });
          break;
        }
    }
    return { talks, more: false };
  }

  /** What was said with all of these words in it, from the newest conversation on. */
  async search(
    words: string,
    wish: Wish,
    { most, all }: { most: number; all: boolean },
  ): Promise<{ hits: Heard[]; until: number | undefined }> {
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
    const { since = 0, until = Number.POSITIVE_INFINITY } = wish;
    const started = Date.now();
    const isFirst = firstTime();
    const hits: Heard[] = [];
    const newest = (await this.#talks(wish)).sort(
      (a, b) => b.changedAt - a.changedAt,
    );
    for (const talk of newest) {
      if (hits.length >= most || Date.now() - started > SEARCH_MS)
        return { hits: hits.slice(0, most), until: talk.changedAt };
      for await (const said of this.#said(talk)) {
        if ((!all && said.who !== "owner") || said.at < since) continue;
        const text = said.text.toLowerCase();
        if (
          said.at <= until &&
          wanted.every((word) => text.includes(word)) &&
          isFirst(said)
        )
          hits.push({ ...said, talk });
      }
    }
    return { hits: hits.slice(0, most), until: undefined };
  }

  /** What was said in one conversation from a place on, until it is `size` long; undefined when there is no such one. */
  async read(
    program: OtherProgram,
    id: string,
    { from, size }: { from?: string | undefined; size: number },
  ): Promise<{ talk: Talk; said: Said[]; next?: string } | undefined> {
    const talk = (await this.#talks({ programs: [program] })).find(
      (one) => one.id === id,
    );
    if (talk === undefined) return undefined;
    const said: Said[] = [];
    let begun = from === undefined;
    let length = 0;
    for await (const one of this.#said(talk)) {
      begun ||= one.place === from;
      if (!begun) continue;
      if (length >= size) return { talk, said, next: one.place };
      said.push(one);
      length += one.text.length;
    }
    return { talk, said };
  }

  /**
   * What the owner said after a moment, of each program its own, oldest first, until it is `size` long. `upTo` is the
   * time of the last of it.
   */
  async after(
    marks: ReadonlyMap<OtherProgram, number>,
    {
      folder,
      size,
      measure,
    }: {
      folder?: string | undefined;
      size: number;
      /** How long a text is once it is shown. */
      measure: (said: Heard) => number;
    },
  ): Promise<{ said: Heard[]; upTo: number | undefined; more: boolean }> {
    const programs = [...marks.keys()];
    const since = Math.min(...marks.values());
    const talks = (await this.#talks({ programs, folder, since })).sort(
      (a, b) => a.startedAt - b.startedAt,
    );
    const isFirst = firstTime();
    const settled = Date.now() - SETTLED_MS;
    const found: { one: Heard; length: number }[] = [];
    // Conversations run side by side, so one is read until all that could come before the end of this piece is known.
    const enough = (before: number) =>
      found.reduce(
        (sum, { one, length }) => (one.at < before ? sum + length : sum),
        0,
      ) >= size;
    let whole = true;
    for (const talk of talks) {
      if (enough(talk.startedAt)) {
        whole = false;
        break;
      }
      const mark = marks.get(talk.program) ?? 0;
      const key = `${talk.program} ${talk.id}`;
      const known = this.#last.get(key);
      if (
        talk.changedAt <= mark ||
        (known?.changedAt === talk.changedAt && known.at <= mark)
      )
        continue;
      let last = 0;
      for await (const said of this.#said(talk)) {
        if (said.who !== "owner") continue;
        last = Math.max(last, said.at);
        if (said.at <= mark || said.at > settled || !isFirst(said)) continue;
        const one = { ...said, talk };
        found.push({ one, length: measure(one) });
      }
      this.#last.set(key, { changedAt: talk.changedAt, at: last });
    }
    found.sort((a, b) => a.one.at - b.one.at);
    let length = 0;
    let end = 0;
    while (
      end < found.length &&
      // What was said at one time is not parted: the mark is a time.
      (length < size || found[end]?.one.at === found[end - 1]?.one.at)
    ) {
      length += found[end]?.length ?? 0;
      end += 1;
    }
    return {
      said: found.slice(0, end).map(({ one }) => one),
      upTo: found[end - 1]?.one.at,
      more: !whole || end < found.length,
    };
  }
}
