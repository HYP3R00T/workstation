// The instruction files of the folders an agent comes to. Those of its own folder and the ones above are in the prompt;
// when it reads or changes a file further down, the files between go along with the result, the nearest last. Each goes
// once, and again when it changed or a summary took it away. What the agent still has is read from its own record.
import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { folderFile } from "../../agent/skills/folder-files.ts";
import { READ_TOOL } from "../../agent/skills/skills.ts";
import type { Message } from "../../models/engine/ai.ts";
import {
  type ConversationId,
  defineExtension,
  hook,
  ToolTask,
} from "../../models/engine/durable.ts";
import type { Program, TakesSteps } from "../../models/programs/program.ts";
import { programOf } from "../../models/programs/programs.ts";
import { context, HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

/** Folders with what other people made, whose instructions are for them. */
const OTHERS = new Set([
  ".git",
  ".venv",
  "__pycache__",
  "node_modules",
  "site-packages",
]);

/** The folders from `top` down to `folder`, without `top` itself; undefined when it is not in there. */
export function foldersDown(top: string, folder: string): string[] | undefined {
  const names = relative(top, folder).split(sep);
  if (names[0] === "") return [];
  if (names[0] === ".." || names.some((name) => OTHERS.has(name)))
    return undefined;
  return names.map((_, at) => join(top, ...names.slice(0, at + 1)));
}

const MARK = /<folder-instructions path="[^"\n]+" version="[\w-]+">/g;
const markOf = (path: string, text: string) =>
  `<folder-instructions path="${path}" version="${createHash("sha256").update(text).digest("base64url").slice(0, 12)}">`;

/**
 * The marks of the files a program still has whole in these messages. What another program was given it knows in short
 * at best, and so are the first `short` messages and results.
 */
export function marksIn(
  messages: readonly Message[],
  program: Program,
  short: number,
): Set<string> {
  const marks = new Set<string>();
  let inputs = 0;
  let own = false;
  for (const message of messages) {
    if (message.role === "assistant") own = programOf(message) === program;
    if (message.role !== "user" && message.role !== "toolResult") continue;
    inputs++;
    if (message.role === "user" || !own || inputs <= short) continue;
    for (const part of message.content)
      if (part.type === "text")
        for (const [mark] of part.text.matchAll(MARK)) marks.add(mark);
  }
  return marks;
}

type Step = { name: string; arguments: Record<string, unknown> };

export class FolderRules extends HostPart {
  /** What each conversation was given since `since`, which a summary or another program changes. */
  readonly #given = new Map<
    number,
    { since: string; marks: Promise<Set<string>> }
  >();

  /** The same for each helper inside a program, which has a context of its own that is nowhere on record. */
  readonly #helpers = new Map<number, Map<string, Set<string>>>();

  forget(id: number): void {
    this.#given.delete(id);
    this.#helpers.delete(id);
  }

  /** What goes along with a step's result; undefined where there is nothing new. */
  beside(
    id: number,
    step: Step,
    cwd: string | undefined,
    short: number,
  ): Promise<string | undefined> {
    return this.#for(id, step, cwd, () => this.#marks(id, short));
  }

  /** The same for a step of a helper that a program runs itself. */
  async forHelper(
    id: number,
    helper: string,
    step: Step,
    cwd: string,
  ): Promise<string | undefined> {
    const helpers = this.#helpers.get(id) ?? new Map<string, Set<string>>();
    this.#helpers.set(id, helpers);
    const marks = helpers.get(helper) ?? new Set<string>();
    helpers.set(helper, marks);
    return this.#for(id, step, cwd, async () => marks).catch(
      (error: unknown) => {
        this.env.log.warn("could not read a folder's instructions", { error });
        return undefined;
      },
    );
  }

  async #for(
    id: number,
    step: Step,
    cwd: string | undefined,
    had: () => Promise<Set<string>>,
  ): Promise<string | undefined> {
    const { path } = step.arguments;
    const takes =
      step.name === READ_TOOL || this.env.tools.changes(step.name) === "path";
    if (!takes || cwd === undefined || typeof path !== "string")
      return undefined;
    const file = await realpath(
      resolve(cwd, path.replace(/^~(?=\/|$)/, homedir())),
    ).catch(() => undefined);
    if (file === undefined) return undefined;
    const folders = await this.#foldersTo(id, file, cwd);
    if (folders.length === 0) return undefined;
    const marks = await had();
    const parts: string[] = [];
    for (const folder of folders) {
      const found = await folderFile(folder);
      if (found === undefined || found.text.trim() === "") continue;
      const mark = markOf(found.path, found.text);
      if (marks.has(mark)) continue;
      marks.add(mark);
      // It is reading or writing this very file.
      if (found.path === file) continue;
      parts.push(
        `${mark}\nThe project's instructions for work in ${folder}, beside those you have. Where they differ, these count there, and they take the place of an earlier version of this file.\n\n${found.text.trim()}\n</folder-instructions>`,
      );
    }
    return parts.length === 0 ? undefined : parts.join("\n\n");
  }

  /** The folders whose files are not in the prompt, from the top one it works in, or another of its project's. */
  async #foldersTo(id: number, file: string, cwd: string): Promise<string[]> {
    const isFolder = (await stat(file).catch(() => undefined))?.isDirectory();
    const folder = isFolder === true ? file : dirname(file);
    const real = (path: string) => realpath(path).catch(() => path);
    const own = foldersDown(await real(cwd), folder);
    if (own !== undefined) return own;
    const { store } = this;
    const project = store.projectIdOf(id);
    for (const other of store.state.projects.find((item) => item.id === project)
      ?.folders ?? []) {
      const top = await real(other);
      const down = foldersDown(top, folder);
      // Of this one nothing is in the prompt.
      if (down !== undefined) return [top, ...down];
    }
    return [];
  }

  async #marks(id: number, short: number): Promise<Set<string>> {
    const conversation = await this.env.harness.conversation(
      id as ConversationId,
      context,
    );
    if (conversation === undefined) return new Set();
    const [view, agent] = await Promise.all([
      conversation.context(context),
      conversation.agent(context),
    ]);
    const program = programOf(agent.model);
    const since = `${view.head?.id ?? 0} ${short} ${program.id}`;
    const given = this.#given.get(id);
    if (given?.since === since) return given.marks;
    const marks = Promise.resolve(marksIn(view.messages, program, short));
    this.#given.set(id, { since, marks });
    return marks;
  }
}

/** The one step after a tool, on every program. `program`: one that takes steps itself. */
export const folderRulePoints = (
  host: () => HostParts | undefined,
  program?: TakesSteps,
) =>
  defineExtension({
    name: "workstation-folder-rules",
    hooks: [
      hook(ToolTask, {
        afterTool: async (call, result, api) => {
          const parts = host();
          // A script gets what it asked for, and nothing beside it.
          if (parts === undefined || result.isError || call.parent)
            return undefined;
          const id = Number(api.conversationId);
          const { cwd } = await api.agent(context);
          const said = await parts.folderRules
            .beside(id, call, cwd, program?.shortUntil(id) ?? 0)
            .catch((error: unknown) => {
              parts.env.log.warn("could not read a folder's instructions", {
                error,
              });
              return undefined;
            });
          return said === undefined
            ? undefined
            : {
                ...result,
                output: [
                  ...(result.output ?? []),
                  { type: "text" as const, text: `\n\n${said}` },
                ],
              };
        },
      }),
    ],
  });
