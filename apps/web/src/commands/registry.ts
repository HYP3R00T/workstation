// The command registry: every command is declared once, and the palette, slash commands and key bindings are
// ways to reach it. A command with none of them can still be run by ID, from another command or (later) an agent.
import type { KeyRule } from "./bindings.ts";
import type { Context } from "./when.ts";

/** One row of a command's own list, shown in the chat box after its slash name, such as `/thinking high`. */
export type Choice = {
  id: string;
  label: string;
  /** The row is the current value; it gets the tick. */
  current: boolean;
  pick: () => void;
};

export type Command = {
  /** Dotted and unique, such as `view.toggleSidebar`. A studio's commands start with the studio's ID. */
  id: string;
  title: string;
  /** Other words the palette finds it by, such as synonyms. */
  keywords?: string;
  /** Shown before the title in the palette, such as "View". */
  category: string;
  /** Where the command applies; when false it is hidden from the palette and its keys do nothing. */
  when?: string;
  /** Listed in the command palette; true unless set false. */
  palette?: boolean;
  /** Slash names in the chat box, such as `/model`. */
  slash?: readonly string[];
  /** Its values, listed in the chat box once its slash name and a space are typed; picking one sets it. */
  choices?: () => readonly Choice[];
  /** Default key bindings. */
  keys?: readonly Omit<KeyRule, "command">[];
  /** Its keys work even while typing in a text field. */
  worksWhileTyping?: boolean;
  run(args?: unknown): void | Promise<void>;
};

export class DuplicateCommand extends Error {
  constructor(id: string) {
    super(`The command ${id} is declared twice.`);
    this.name = "DuplicateCommand";
  }
}

export class CommandRegistry {
  readonly #commands = new Map<string, Command>();
  readonly #listeners = new Set<() => void>();
  #version = 0;
  #snapshot: readonly Command[] = [];

  /** Add commands; returns a function that removes them. */
  register(...commands: Command[]): () => void {
    for (const command of commands) {
      if (this.#commands.has(command.id))
        throw new DuplicateCommand(command.id);
    }
    for (const command of commands) this.#commands.set(command.id, command);
    this.#changed();
    return () => {
      for (const command of commands) {
        if (this.#commands.get(command.id) === command) {
          this.#commands.delete(command.id);
        }
      }
      this.#changed();
    };
  }

  get(id: string): Command | undefined {
    return this.#commands.get(id);
  }

  all(): Command[] {
    return [...this.#commands.values()];
  }

  /** The default key rules every command declares. */
  defaultRules(): KeyRule[] {
    return this.all().flatMap((command) =>
      (command.keys ?? []).map((key) => ({ ...key, command: command.id })),
    );
  }

  /** The command a slash name runs, such as `/model`. */
  bySlash(name: string): Command | undefined {
    const wanted = name.toLowerCase();
    return this.all().find((command) =>
      command.slash?.some((slash) => slash.toLowerCase() === wanted),
    );
  }

  /** Changes when commands are added or removed. */
  get version(): number {
    return this.#version;
  }

  /** All commands, as one array that stays the same object until commands change; for useSyncExternalStore. */
  snapshot(): readonly Command[] {
    return this.#snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    this.#version++;
    this.#snapshot = [...this.#commands.values()];
    for (const listener of this.#listeners) listener();
  }
}

export type { Context };
