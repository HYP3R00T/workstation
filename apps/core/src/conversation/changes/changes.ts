// Undo for what agents do to files. A folder is looked at before and after each tool that can change it, so what a call
// changed is known whatever it ran, and what anyone else did in between is not taken for the agent's. Undoing puts a
// file back only while it is still exactly as the agent left it.
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type {
  ChangedFiles,
  ChangeState,
  FileChangeKind,
  TurnChanges,
  TurnQuery,
  UndoChanges,
} from "@workstation/protocol";
import { messageOf } from "../../base/shared/errors.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import {
  FolderLeftOut,
  KEEP_DAYS,
  rootOf,
  type Snapshot,
  Snapshots,
  same,
} from "../../computer/files/snapshots.ts";
import {
  type ConversationId,
  defineExtension,
  hook,
  ToolTask,
} from "../../models/engine/durable.ts";
import { NOT_RUN } from "../hooks/hook-points.ts";
import { context, HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";
import {
  ChangeLog,
  type ChangeRecord,
  type MergedChange,
  mergeChanges,
  settleShared,
} from "./change-records.ts";

/** A call that changed more files than this made something, rather than edited: listing it would help no one. */
const MOST_CHANGED = 2000;

type Open = {
  at: number;
  root: string;
  only?: string;
  before?: Snapshot;
  leftOut?: string;
};

export class Changes extends HostPart {
  #log: ChangeLog | undefined;
  #snapshots: Snapshots | undefined;
  readonly #open = new Map<string, Open>();
  #tidying: NodeJS.Timeout[] = [];

  /** Where the records and the folders' copies are kept; without this nothing is. */
  start(folder: string): void {
    this.#snapshots = new Snapshots(join(folder, "restore"));
    this.#log = new ChangeLog(
      join(folder, "core", "changes.jsonl"),
      this.env.log,
      Date.now() - KEEP_DAYS * 86_400_000,
    );
    const tidy = () =>
      void this.#snapshots?.tidy().catch((error: unknown) => {
        this.env.log.warn("could not tidy the copies of changed files", {
          error,
        });
      });
    this.#tidying = [
      setTimeout(tidy, 60_000).unref(),
      setInterval(tidy, 86_400_000).unref(),
    ];
  }

  close(): Promise<void> {
    for (const timer of this.#tidying) clearTimeout(timer);
    return this.#log?.close() ?? Promise.resolve();
  }

  forget(id: number): void {
    this.#log?.forget(id);
  }

  /** Looks at the folder before a call that may change it. A failure here never holds the call up. */
  async before(
    id: number,
    call: { id: string; name: string; arguments: Record<string, unknown> },
    cwd: string | undefined,
  ): Promise<void> {
    const changes = this.env.tools.changes(call.name);
    if (
      this.#snapshots === undefined ||
      changes === undefined ||
      cwd === undefined ||
      !this.env.undo()
    )
      return;
    const open: Open = { at: Date.now(), root: cwd };
    try {
      open.root = await rootOf(cwd);
      if (changes === "path") {
        const path = resolve(
          cwd,
          String(call.arguments.path ?? "").replace(/^~(?=\/)/, homedir()),
        );
        if (outside(open.root, path))
          open.root = await rootOf(await near(path));
        open.only = relative(open.root, path);
      }
      open.before = await this.#snapshots.take(open.root, open.only);
    } catch (error) {
      if (!(error instanceof FolderLeftOut))
        this.env.log.warn("could not keep a copy before a change", {
          error,
          folder: open.root,
        });
      open.leftOut = messageOf(error);
    }
    this.#open.set(`${id}:${call.id}`, open);
  }

  async after(id: number, call: { id: string; name: string }): Promise<void> {
    const key = `${id}:${call.id}`;
    const open = this.#open.get(key);
    this.#open.delete(key);
    if (open === undefined || this.#snapshots === undefined) return;
    const record: ChangeRecord = {
      at: open.at,
      end: Date.now(),
      conversations: await this.#above(id),
      tool: call.name,
      root: open.root,
      files: [],
    };
    const leftOut = open.leftOut === undefined ? [] : [open.leftOut];
    if (open.before !== undefined)
      try {
        const now = await this.#snapshots.take(open.root, open.only);
        record.files = await this.#snapshots.between(
          open.root,
          open.before.tree,
          now.tree,
        );
        for (const { path, at } of now.large)
          if (at >= open.at) leftOut.push(`${path} is over 10 MB.`);
        if (record.files.length > MOST_CHANGED) {
          leftOut.push(
            `A command changed ${record.files.length.toLocaleString("en")} files at once.`,
          );
          record.files = [];
        }
      } catch (error) {
        this.env.log.warn("could not see what a call changed", {
          error,
          folder: open.root,
        });
        leftOut.push(messageOf(error));
      }
    if (leftOut.length > 0) record.leftOut = leftOut;
    const others = (await this.#log?.all()) ?? [];
    const shown = JSON.stringify(others.slice(-50));
    settleShared(
      record,
      others.slice(-50),
      (tool) => this.env.tools.changes(tool) === "path",
    );
    if (record.files.length > 0 || leftOut.length > 0)
      this.#log?.add(record, JSON.stringify(others.slice(-50)) !== shown);
  }

  /** A conversation, then the one whose agent started it, and so on up. */
  async #above(id: number): Promise<number[]> {
    const ids = [id];
    for (let at: number | undefined = id; at !== undefined; ) {
      const from: number = at;
      const record = await this.env.harness.commit(
        (tx) => tx.conversation(from as ConversationId),
        context,
      );
      at =
        this.store.find(from)?.workerOf ??
        (record?.owner === undefined
          ? undefined
          : Number(record.owner.conversationId));
      if (at === undefined || ids.includes(at)) break;
      ids.push(at);
    }
    return ids;
  }

  async #records(id: number, turn?: TurnQuery): Promise<ChangeRecord[]> {
    this.store.stored(this.store.state, id);
    return ((await this.#log?.all()) ?? []).filter(
      (record) =>
        record.conversations.includes(id) &&
        (turn === undefined ||
          (record.at >= turn.from && record.at < (turn.to ?? Infinity))),
    );
  }

  /** When each file a conversation changed was last changed, whatever did it: also by a command. */
  async filesOf(id: number): Promise<Map<string, number>> {
    const files = new Map<string, number>();
    for (const record of (await this.#log?.all()) ?? [])
      if (record.conversations[0] === id)
        for (const file of record.files)
          if (file.after !== undefined)
            files.set(join(record.root, file.path), record.end);
          else files.delete(join(record.root, file.path));
    return files;
  }

  /** The files each call changed, for the cards under answers and the Files view. */
  async list(id: number): Promise<ChangedFiles> {
    return {
      calls: (await this.#records(id))
        .filter((record) => record.files.length > 0)
        .map(({ at, tool, root, files }) => ({
          at,
          tool,
          files: files.map((file) => ({
            path: join(root, file.path),
            kind: kindOf(file),
          })),
        })),
    };
  }

  /** A turn's changes, and how each file stands now. */
  async turn(id: number, turn: TurnQuery): Promise<TurnChanges> {
    const records = await this.#records(id, turn);
    const files = [];
    for (const file of mergeChanges(records)) {
      if (file.added === undefined) {
        const text = await this.#diff(file);
        if (text !== undefined) Object.assign(file, countLines(text));
      }
      files.push({
        path: join(file.root, file.path),
        name: file.path,
        kind: kindOf(file),
        ...(file.added === undefined ? {} : { added: file.added }),
        ...(file.removed === undefined ? {} : { removed: file.removed }),
        state: await this.#stateOf(file),
      });
    }
    return {
      files: files.sort((a, b) => a.path.localeCompare(b.path)),
      leftOut: [...new Set(records.flatMap((record) => record.leftOut ?? []))],
    };
  }

  /** One file's changed lines in a turn; undefined for a binary file. */
  async diff(
    id: number,
    turn: TurnQuery,
    path: string,
  ): Promise<{ diff?: string }> {
    const file = mergeChanges(await this.#records(id, turn)).find(
      (item) => join(item.root, item.path) === path,
    );
    if (file === undefined) throw new WorkspaceError(404, "No such change.");
    const diff = await this.#diff(file).catch(() => {
      throw new WorkspaceError(410, "This change is no longer kept.");
    });
    return diff === undefined ? {} : { diff };
  }

  #diff(file: MergedChange): Promise<string | undefined> {
    return (this.#snapshots as Snapshots).diff(
      file.root,
      file.before,
      file.after,
    );
  }

  /** Undoes a turn's changes, or does them again, wherever nobody else changed the file; says how each one stands. */
  async undo(id: number, asked: UndoChanges): Promise<TurnChanges> {
    if (this.host.runs.busy.has(id))
      throw new WorkspaceError(409, "Stop the agent or wait until it is done.");
    const files = mergeChanges(await this.#records(id, asked)).filter(
      (file) =>
        !file.between &&
        (asked.paths === undefined
          ? !file.shared
          : asked.paths.includes(join(file.root, file.path))),
    );
    const from = asked.redo === true ? "before" : "after";
    const to = asked.redo === true ? "after" : "before";
    // What goes away goes first: a folder may take the place of a file.
    for (const file of files.sort(
      (a, b) => Number(a[to] !== undefined) - Number(b[to] !== undefined),
    ))
      await this.#snapshots
        ?.put(file.root, file.path, file[from], file[to])
        .catch((error: unknown) => {
          this.env.log.warn("could not put a file back", {
            error,
            path: file.path,
          });
          throw new WorkspaceError(
            500,
            `${file.path} could not be put back: ${messageOf(error)}`,
          );
        });
    return this.turn(id, asked);
  }

  async #stateOf(file: MergedChange): Promise<ChangeState> {
    const now = await this.#snapshots?.now(file.root, file.path);
    if (same(now, file.before)) return "undone";
    if (file.between) return "between";
    if (!same(now, file.after)) return "since";
    return file.shared ? "shared" : "done";
  }
}

const kindOf = ({
  before,
  after,
}: {
  before?: unknown;
  after?: unknown;
}): FileChangeKind =>
  before === undefined ? "added" : after === undefined ? "removed" : "changed";

const outside = (root: string, path: string): boolean => {
  const inside = relative(root, path);
  return inside.startsWith("..") || isAbsolute(inside);
};

/** The nearest folder there is above a path. */
async function near(path: string): Promise<string> {
  let folder = dirname(path);
  while (
    folder !== "/" &&
    (await stat(folder).catch(() => undefined))?.isDirectory() !== true
  )
    folder = dirname(folder);
  return folder;
}

function countLines(diff: string): { added: number; removed: number } {
  const lines = diff.split("\n");
  return {
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}

export function changePoints(
  host: () => Pick<HostParts, "changes" | "versions"> | undefined,
) {
  return defineExtension({
    name: "workstation-changes",
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, api, chord) => {
          const { cwd } = await api.agent(chord);
          await host()?.versions.ready(Number(api.conversationId));
          await host()?.changes.before(Number(api.conversationId), call, cwd);
          return undefined;
        },
        afterTool: async (call, result, api) => {
          // One that was held back did nothing; one that was stopped may have.
          if (
            result.diagnostics?.some(
              ({ code }) => NOT_RUN.has(code ?? "") && code !== "aborted",
            )
          )
            return undefined;
          await host()?.changes.after(Number(api.conversationId), call);
          return undefined;
        },
      }),
    ],
  });
}
