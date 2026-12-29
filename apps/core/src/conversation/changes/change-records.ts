// The files agents changed, one record for each tool call that changed any, kept for two weeks beside Core's other
// files. A turn's changes are its calls' put together.
import { appendFile, readFile } from "node:fs/promises";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { type FileChange, same } from "../../computer/files/snapshots.ts";

export type ChangeRecord = {
  at: number;
  end: number;
  /** The conversation the call ran in, then those above it, whose turns it is part of. */
  conversations: number[];
  tool: string;
  /** The folder paths are from. */
  root: string;
  files: (FileChange & {
    /** Another conversation's command ran at the same time and saw the same change: either may have made it. */
    shared?: true;
  })[];
  /** What changed but is not kept, in words. */
  leftOut?: string[];
};

export type MergedChange = FileChange & {
  root: string;
  shared: boolean;
  /** Someone else changed it between two of the calls. */
  between: boolean;
};

/** Each file once: as it was before the first call that changed it, and after the last. */
export function mergeChanges(records: readonly ChangeRecord[]): MergedChange[] {
  const merged = new Map<string, MergedChange>();
  for (const record of [...records].sort((a, b) => a.end - b.end))
    for (const file of record.files) {
      const key = `${record.root}\0${file.path}`;
      const known = merged.get(key);
      if (known === undefined) {
        merged.set(key, {
          ...file,
          root: record.root,
          shared: file.shared === true,
          between: false,
        });
        continue;
      }
      known.shared ||= file.shared === true;
      // Two calls at the same time saw one change.
      if (same(known.before, file.before) && same(known.after, file.after))
        continue;
      if (!same(known.after, file.before)) known.between = true;
      delete known.after;
      if (file.after !== undefined) known.after = file.after;
      // The counts of two steps do not add up to those of the whole.
      delete known.added;
      delete known.removed;
    }
  return [...merged.values()].filter((file) => !same(file.before, file.after));
}

/** Who made a change that two conversations' calls saw at the same time: a call that names its file, if one does. */
export function settleShared(
  record: ChangeRecord,
  others: readonly ChangeRecord[],
  names: (tool: string) => boolean,
): void {
  for (const other of others) {
    if (
      other.root !== record.root ||
      other.end < record.at ||
      other.conversations[0] === record.conversations[0]
    )
      continue;
    for (const file of [...record.files]) {
      const theirs = other.files.find(
        (item) => item.path === file.path && same(item.after, file.after),
      );
      if (theirs === undefined) continue;
      if (names(other.tool) && !names(record.tool))
        record.files = record.files.filter((item) => item !== file);
      else if (names(record.tool) && !names(other.tool))
        other.files = other.files.filter((item) => item !== theirs);
      else {
        file.shared = true;
        theirs.shared = true;
      }
    }
  }
}

export class ChangeLog {
  readonly #file: string;
  readonly #log: Logger;
  #records: ChangeRecord[] = [];
  #saving: Promise<void>;

  constructor(file: string, log: Logger, oldest: number) {
    this.#file = file;
    this.#log = log;
    this.#saving = this.#read(oldest);
  }

  async #read(oldest: number): Promise<void> {
    const text = await readFile(this.#file, "utf8").catch(() => "");
    const read = text.split("\n").flatMap((line) => {
      try {
        return line === "" ? [] : [JSON.parse(line) as ChangeRecord];
      } catch {
        return [];
      }
    });
    const kept = read.filter((record) => record.at >= oldest);
    this.#records.unshift(...kept);
    if (kept.length < read.length) await this.#write();
  }

  #write(): Promise<void> {
    return writePrivateFile(
      this.#file,
      this.#records.map((record) => `${JSON.stringify(record)}\n`).join(""),
    );
  }

  #save(work: () => Promise<void>): void {
    this.#saving = this.#saving.then(work).catch((error: unknown) => {
      this.#log.warn("could not save what agents changed", { error });
    });
  }

  /** Adds a record; with `rewrite`, earlier ones changed too. */
  add(record: ChangeRecord, rewrite: boolean): void {
    this.#records.push(record);
    this.#save(() =>
      rewrite
        ? this.#write()
        : appendFile(this.#file, `${JSON.stringify(record)}\n`, {
            mode: 0o600,
          }),
    );
  }

  async all(): Promise<readonly ChangeRecord[]> {
    await this.#saving;
    return this.#records;
  }

  /** Forgets a deleted conversation's own calls. */
  forget(id: number): void {
    const kept = this.#records.filter((item) => item.conversations[0] !== id);
    if (kept.length === this.#records.length) return;
    this.#records = kept;
    this.#save(() => this.#write());
  }

  close(): Promise<void> {
    return this.#saving;
  }
}
