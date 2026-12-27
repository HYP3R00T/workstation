// The tasks and parked ideas of the owner, in a file of theirs. They change it on Home, their assistant with
// admin_tasks.
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  type ChangeTask,
  DailyBrief,
  type NewTask,
  type ServerEvent,
  TaskItem,
  type TaskState,
} from "@workstation/protocol";
import { z } from "zod";
import type { Logger } from "../logging/logger.ts";
import { RequestError } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import { writePrivateFile } from "../storage/home.ts";

type Listener = (event: Extract<ServerEvent, { type: "tasks" }>) => void;

/** What is finished stays this long in the list, and then goes. */
const DONE_MS = 7 * 24 * 60 * 60_000;
const MOST = 500;
/** Suggestions turned down that are remembered, so that they do not come again. */
const DECLINED = 50;

type Kept = { items: TaskItem[]; brief?: DailyBrief; declined?: string[] };

export class Tasks {
  readonly #path: string;
  readonly #now: () => number;
  #items: TaskItem[];
  #brief: DailyBrief | undefined;
  #declined: readonly string[];
  #saving: Promise<void> = Promise.resolve();
  readonly #listeners = new Set<Listener>();

  private constructor(path: string, kept: Kept, now: () => number) {
    this.#path = path;
    this.#items = kept.items;
    this.#brief = kept.brief;
    this.#declined = kept.declined ?? [];
    this.#now = now;
  }

  static async open(
    path: string,
    log: Logger,
    now: () => number = Date.now,
  ): Promise<Tasks> {
    let kept: Kept = { items: [] };
    const text = await readFile(path, "utf8").catch(() => undefined);
    if (text !== undefined)
      try {
        const all = z
          .object({
            items: z.array(z.unknown()),
            brief: DailyBrief.optional().catch(undefined),
            declined: z.array(z.string()).optional().catch(undefined),
          })
          .parse(JSON.parse(text));
        kept = {
          ...given({ brief: all.brief, declined: all.declined }),
          items: all.items.flatMap((raw) => TaskItem.safeParse(raw).data ?? []),
        };
        if (kept.items.length < all.items.length)
          await copyFile(path, `${path}.unread`);
      } catch (error) {
        await copyFile(path, `${path}.unread`);
        log.warn("could not read the tasks file", { error: String(error) });
      }
    return new Tasks(path, kept, now);
  }

  state(): TaskState {
    const from = this.#now() - DONE_MS;
    return {
      items: this.#items.filter(
        ({ done }) => done === undefined || done > from,
      ),
      ...given({ brief: this.#brief }),
    };
  }

  get declined(): readonly string[] {
    return this.#declined;
  }

  /** Takes the brief of the day in the place of the last one. */
  async brief(brief: DailyBrief): Promise<void> {
    this.#brief = brief;
    await this.#set(this.#items);
  }

  /** The owner's answer to a suggestion of the brief. */
  async answer(id: string, add: boolean): Promise<void> {
    const brief = this.#brief;
    const found = brief?.suggestions.find((item) => item.id === id);
    if (brief === undefined || found === undefined)
      throw new RequestError(404, "It is no longer suggested.");
    this.#brief = {
      ...brief,
      suggestions: brief.suggestions.filter((item) => item !== found),
    };
    const { id: _, ...task } = found;
    if (add) await this.add({ ...task, kind: "task" });
    else this.#declined = [...this.#declined, task.text].slice(-DECLINED);
    await this.#set(this.#items);
  }

  get(id: string): TaskItem {
    const found = this.#items.find((item) => item.id === id);
    if (found === undefined)
      throw new RequestError(404, "It is no longer in the list.");
    return found;
  }

  async add(input: NewTask): Promise<TaskItem> {
    if (this.state().items.length >= MOST)
      throw new RequestError(409, "The list is full. Finish or forget some.");
    // The same words twice is one thing said twice.
    const same = this.#items.find(
      ({ text, done, kind }) =>
        done === undefined &&
        kind === input.kind &&
        text.toLowerCase() === input.text.toLowerCase(),
    );
    if (same !== undefined) return same;
    const item: TaskItem = {
      ...input,
      id: randomUUID().slice(0, 8),
      at: this.#now(),
    };
    await this.#set([...this.#items, item]);
    return item;
  }

  async change(id: string, patch: ChangeTask): Promise<TaskItem> {
    const { done, ...was } = this.get(id);
    const item: TaskItem = {
      ...was,
      ...given({ text: patch.text }),
      ...given({
        done:
          patch.done === undefined
            ? done
            : patch.done
              ? this.#now()
              : undefined,
      }),
    };
    if (patch.kind !== undefined && patch.kind !== was.kind) {
      item.kind = patch.kind;
      item.at = this.#now();
      delete item.done;
    }
    await this.#set(
      this.#items.map((other) => (other.id === id ? item : other)),
    );
    return item;
  }

  async remove(id: string): Promise<void> {
    this.get(id);
    await this.#set(this.#items.filter((item) => item.id !== id));
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    listener({ type: "tasks", state: this.state() });
    return () => this.#listeners.delete(listener);
  }

  #kept(): Kept {
    return {
      items: this.#items,
      ...given({ brief: this.#brief }),
      declined: [...this.#declined],
    };
  }

  async #set(items: TaskItem[]): Promise<void> {
    this.#items = items;
    this.#items = this.state().items;
    for (const listener of this.#listeners)
      listener({ type: "tasks", state: this.state() });
    // One write at a time, each with the list as it is when its turn comes.
    const write = this.#saving
      .catch(() => {})
      .then(async () => {
        await mkdir(dirname(this.#path), { recursive: true });
        await writePrivateFile(
          this.#path,
          `${JSON.stringify(this.#kept(), null, 2)}\n`,
        );
      });
    this.#saving = write;
    await write;
  }
}
