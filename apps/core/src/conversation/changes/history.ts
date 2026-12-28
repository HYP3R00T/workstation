// Keeps how what shapes the agents was before: the instructions they ran with, the notes, the skills, agents and other
// texts in the owner's folder, and the settings. Written a moment after an answer or a change, and only when something is
// different. No secret goes in: saved ones are masked, what looks like a key is hidden, and of the settings only those
// go in whose values can hold neither a key nor a path.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { redactKeys } from "../../base/logging/redact.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { TextHistory } from "../../base/storage/history.ts";
import { resolveHome } from "../../base/storage/home.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { HostPart } from "../host/part.ts";

/** A moment, so that several changes make one version. */
const WAIT_MS = 2000;
/** The longest text it keeps, and the most files of the owner's folder. */
const MOST_TEXT = 256 * 1024;
const MOST_FILES = 2000;

/** Settings that hold a model's name, or a list of them. Any other free text may be a path or worse. */
const MODEL_SETTINGS = new Set([
  "models.background",
  "models.enabled",
  "models.offered",
  "models.defaultModel",
  "models.helpers",
  "models.summaries",
  "learning.model",
  "tools.imageModel",
  "tools.decisionModel",
]);

/** What a project's settings hold that says how its agents work: no folders, sites, commands or computers. */
const PROJECT_KEYS = [
  ...["name", "model", "thinkingLevel", "tools", "skills", "agents", "hooks"],
  ...["autoCompaction", "compaction", "review", "isolation", "sandbox"],
  ...["parallel", "startAs"],
] as const;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** The settings whose values can be kept, in the order they are declared. */
export function keptSettings(
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { key, type } of SETTINGS as readonly SettingDefinition[])
    if (
      key in values &&
      (type === "boolean" || type === "enum" || MODEL_SETTINGS.has(key))
    )
      out[key] = values[key];
  return out;
}

export class History extends HostPart {
  /** This computer's settings; Core sets it. */
  settings: () => Readonly<Record<string, unknown>> = () => ({});
  #store: TextHistory | undefined;
  /** Instructions that answers ran with, until they are kept. */
  #ran = new Map<string, string>();
  #timer: NodeJS.Timeout | undefined;
  #queue: Promise<void> = Promise.resolve();
  #failed = false;

  start(machineHome: string | undefined): void {
    if (machineHome === undefined) return;
    this.#store = new TextHistory(resolveHome(machineHome).history);
    this.look();
  }

  /** A text as it may be kept. */
  clean(text: string): string {
    return redactKeys(maskSecrets(text, this.env.secrets?.allValues() ?? {}));
  }

  /** An answer ran with this text, which is clean. */
  ran(path: string, text: string): void {
    if (this.#store !== undefined) this.#ran.set(path, text);
  }

  /** Something may have changed. */
  look(): void {
    if (this.#store === undefined || this.#timer !== undefined) return;
    this.#timer = setTimeout(() => void this.keep(), WAIT_MS);
    this.#timer.unref();
  }

  /** Keeps what is there now. */
  keep(): Promise<void> {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#queue = this.#queue.then(async () => {
      const ran = this.#ran;
      this.#ran = new Map();
      try {
        await this.#store?.keep(
          new Map([...(await this.#files()), ...ran]),
          (path) => path.startsWith("instructions/"),
        );
        this.#failed = false;
      } catch (error) {
        this.#ran = new Map([...ran, ...this.#ran]);
        // Once is enough: the same is tried after every answer.
        if (!this.#failed)
          this.env.log.warn("could not keep the history", { error });
        this.#failed = true;
      }
    });
    return this.#queue;
  }

  async close(): Promise<void> {
    if (this.#timer !== undefined) await this.keep();
    await this.#queue;
    this.#store = undefined;
  }

  async #files(): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    const put = (path: string, text: string) =>
      files.set(path, this.clean(text));
    const { state } = this.store;
    put("settings/machine.json", json(keptSettings(this.settings())));
    const { model, thinkingLevel, tools, skills, agents, hooks } = state;
    put(
      "settings/everywhere.json",
      json({ model, thinkingLevel, tools, skills, agents, hooks }),
    );
    for (const project of state.projects)
      put(
        `settings/projects/${project.id}.json`,
        json(
          Object.fromEntries(PROJECT_KEYS.map((key) => [key, project[key]])),
        ),
      );
    for (const scope of ["global", ...state.projects.map(({ id }) => id)]) {
      const text = this.notesOf(scope);
      if (text !== "") put(notesPath(scope), text);
    }
    if (this.env.workstationFolder !== undefined) {
      const root = this.store.root();
      for (const path of await ownTexts(root)) {
        // A link could lead to a file no agent may read: the guard says so, and it is left out.
        const text = await readOpen(join(root, path)).catch(() => undefined);
        if (text !== undefined && text.length <= MOST_TEXT)
          put(`folder/${path}`, text);
      }
    }
    return files;
  }

  /** Notes as text, one a line. */
  notesOf(scope: string): string {
    return (this.store.state.notes ?? [])
      .filter((note) => note.scope === scope)
      .map((note) => `- ${note.text}\n`)
      .join("");
  }
}

export const notesPath = (scope: string) =>
  `notes/${scope === "global" ? "athena" : scope}.md`;

/** The texts in the owner's folder that agents read as instructions. The notes are kept from Core's copy. */
async function ownTexts(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (folder: string, only?: string): Promise<void> => {
    const entries = await readdir(join(root, folder), {
      withFileTypes: true,
    }).catch(() => []);
    for (const entry of entries) {
      const { name } = entry;
      if (found.length >= MOST_FILES) return;
      if (name.startsWith(".") || name === "node_modules") continue;
      const path = `${folder}/${name}`;
      if (entry.isDirectory() && only === undefined) await walk(path);
      else if (
        entry.isFile() &&
        name.endsWith(".md") &&
        path !== "coordinator/notes.md" &&
        (only === undefined || name === only)
      )
        found.push(path);
    }
  };
  for (const folder of ["coordinator", "skills", "agents", "settings/prompts"])
    await walk(folder);
  const projects = await readdir(join(root, "projects")).catch(() => []);
  for (const name of projects) await walk(`projects/${name}`, "lead.md");
  return found;
}
