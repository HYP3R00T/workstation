// The coordinators' notes: files in the owner's folder, with Core's copy kept in line.
import { randomUUID } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { MemoryNote, MemoryTopic } from "@workstation/protocol";
import { readOpen } from "../../fence/guard.ts";
import { given } from "../../shared/given.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { editablePath, writeText } from "../coordinator-files.ts";
import {
  ATHENA_NOTES_LIMIT,
  athenaNotesFile,
  notesFile,
  notesFrom,
  readNotes,
  writeNotes,
} from "../notes-file.ts";
import { HostPart } from "./part.ts";

export class Notes extends HostPart {
  /**
   * Keeps a note for Athena (`global`) or a project's coordinator; it is in their instructions from the next answer.
   * A project's notes are a file in its Workstation folder, which this writes.
   */
  async remember(
    scope: string,
    text: string,
    from: MemoryNote["from"],
  ): Promise<MemoryNote> {
    await this.readNotes(scope);
    const note = await this.store.change(async (state) => {
      if (scope !== "global" && !state.projects.some((p) => p.id === scope))
        throw new WorkspaceError(404, "No such project.");
      const used = (state.notes ?? [])
        .filter((item) => item.scope === "global")
        .reduce((sum, item) => sum + item.text.length + 3, 0);
      if (scope === "global" && used + text.trim().length > ATHENA_NOTES_LIMIT)
        throw new WorkspaceError(
          409,
          `Athena's notes are full (${ATHENA_NOTES_LIMIT} characters): forget or merge one first.`,
        );
      const note: MemoryNote = {
        id: randomUUID().slice(0, 8),
        scope,
        text: text.trim(),
        at: Date.now(),
        ...given({ from }),
      };
      return {
        state: { ...state, notes: [...(state.notes ?? []), note] },
        result: note,
      };
    });
    await this.#writeNotes(scope);
    return note;
  }

  /** Rewrites a note's text. */
  async editNote(id: string, text: string): Promise<MemoryNote> {
    await this.readNotes(this.#noteScope(id));
    const note = await this.store.change(async (state) => {
      const found = (state.notes ?? []).find((note) => note.id === id);
      if (found === undefined) throw new WorkspaceError(404, "No such note.");
      const note = { ...found, text: text.trim(), at: Date.now() };
      return {
        state: {
          ...state,
          notes: (state.notes ?? []).map((item) =>
            item.id === id ? note : item,
          ),
        },
        result: note,
      };
    });
    await this.#writeNotes(note.scope);
    return note;
  }

  /** Drops a note; `scope` limits it to one coordinator's own. */
  async forget(id: string, scope?: string): Promise<MemoryNote> {
    await this.readNotes(scope ?? this.#noteScope(id));
    const gone = await this.store.change(async (state) => {
      const found = (state.notes ?? []).find(
        (note) =>
          note.id === id && (scope === undefined || note.scope === scope),
      );
      if (found === undefined) throw new WorkspaceError(404, "No such note.");
      const notes = (state.notes ?? []).filter((note) => note.id !== id);
      return {
        state: { ...state, notes: notes.length === 0 ? undefined : notes },
        result: found,
      };
    });
    await this.#writeNotes(gone.scope);
    return gone;
  }

  /** What Athena wrote down at length, the newest first. */
  async topics(): Promise<MemoryTopic[]> {
    const folder = join(dirname(athenaNotesFile(this.store.root())), "topics");
    const names = (await readdir(folder).catch(() => [])).filter(
      (name) => name.endsWith(".md") && name !== "README.md",
    );
    const topics = await Promise.all(
      names.map(async (name) => {
        const path = join(folder, name);
        return {
          name: name.slice(0, -3),
          text: await readOpen(path),
          changedAt: (await stat(path)).mtimeMs,
        };
      }),
    );
    return topics.sort((a, b) => b.changedAt - a.changedAt);
  }

  /** Rewrites a topic that is there, or with no text drops it. */
  async setTopic(name: string, text: string | undefined): Promise<void> {
    const path = editablePath(this.store.root(), `topics/${name}`);
    if (
      path === undefined ||
      !(await this.topics()).some((topic) => topic.name === name)
    )
      throw new WorkspaceError(404, "No such topic.");
    if (text === undefined) await rm(path);
    else await writeText(path, text.endsWith("\n") ? text : `${text}\n`);
  }

  #noteScope(id: string): string | undefined {
    return (this.store.state.notes ?? []).find((note) => note.id === id)?.scope;
  }

  /** The notes file a scope names: a project's, or Athena's own (`global`) at the top of the Workstation folder. */
  #notesOf(
    scope: string | undefined,
  ): { path: string; name: string; about?: string } | undefined {
    if (scope === undefined || this.env.workstationFolder === undefined)
      return undefined;
    if (scope === "global")
      return {
        path: athenaNotesFile(this.store.root()),
        name: this.store.state.profile.name,
        about: `What ${this.store.state.profile.name} keeps between conversations, loaded on every turn: one fact per line, details in topics/.`,
      };
    const project = this.store.state.projects.find((item) => item.id === scope);
    return project === undefined
      ? undefined
      : {
          path: notesFile(this.store.root(), project.name),
          name: project.name,
        };
  }

  /**
   * Takes a project's notes from its file, which the owner may have edited, into Core's copy. With no file yet (a
   * renamed project) the copy is written out instead. A file that cannot be read leaves
   * the copy as it is.
   */
  async readNotes(scope: string | undefined): Promise<void> {
    const file = this.#notesOf(scope);
    if (file === undefined || scope === undefined) return;
    let texts: string[] | undefined;
    try {
      texts = await readNotes(file.path);
    } catch (error) {
      this.env.log.warn(`could not read ${file.path}`, { error });
      return;
    }
    if (texts === undefined) {
      if ((this.store.state.notes ?? []).some((note) => note.scope === scope))
        await this.#writeNotes(scope);
      return;
    }
    const read = texts;
    await this.store.update(async (state) => {
      const all = state.notes ?? [];
      const next = notesFrom(
        all.filter((note) => note.scope === scope),
        read,
        scope,
        () => randomUUID().slice(0, 8),
        Date.now(),
      );
      if (next === undefined) return state;
      const notes = [...all.filter((note) => note.scope !== scope), ...next];
      return { ...state, notes: notes.length === 0 ? undefined : notes };
    });
  }

  /** Writes a project's notes file from Core's copy. With no notes and no file, none is made. */
  async #writeNotes(scope: string): Promise<void> {
    const file = this.#notesOf(scope);
    if (file === undefined) return;
    const texts = (this.store.state.notes ?? [])
      .filter((note) => note.scope === scope)
      .map((note) => note.text);
    try {
      if (texts.length === 0 && (await readNotes(file.path)) === undefined)
        return;
      await writeNotes(file.path, file.name, texts, file.about);
    } catch (error) {
      this.env.log.warn(`could not write ${file.path}`, { error });
    }
  }
}
