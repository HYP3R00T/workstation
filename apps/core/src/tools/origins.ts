// Where each built-in tool's code lives, for Preferences › Advanced › Tools: Durable's package and version with the
// file of its built code, or a file of Core's own. The owner can read the file there; nothing edits it.
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const DURABLE = "@earendil-works/pi-durable";
const durableJson = require.resolve(`${DURABLE}/package.json`);
const durableDir = dirname(durableJson);
const durableVersion = (require(durableJson) as { version: string }).version;

const core = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));
const durable = (relative: string) => join(durableDir, "dist", relative);

export type ToolOrigin = { source: string; file?: string };

/** Durable's tools by name, with the file their built code is in. */
const DURABLE_FILES: Record<string, string> = {
  read: "tools/read.js",
  write: "tools/write.js",
  edit: "tools/edit.js",
  bash: "tools/bash.js",
  tool_search: "tool-search/tool-search.js",
  codemode: "codemode/codemode.js",
};

/** Core's own groups by ID, with the file their tools are written in. */
const CORE_FILES: Record<string, string> = {
  ask: "./ask.ts",
  agents: "./subagent.ts",
  reminders: "./reminders.ts",
  skills: "../skills/skills.ts",
  stub: "../providers/stub.ts",
};

/** A tool's origin, by its group and name. */
export function toolOrigin(groupId: string, name: string): ToolOrigin {
  const own = CORE_FILES[groupId];
  if (own !== undefined) return { source: "Core", file: core(own) };
  const built = DURABLE_FILES[name];
  return {
    source: `${DURABLE}@${durableVersion}`,
    ...(built === undefined ? {} : { file: durable(built) }),
  };
}

/** The text of a tool's file, or undefined when it has none or it cannot be read. */
export async function readOrigin(
  origin: ToolOrigin,
): Promise<{ path: string; text: string } | undefined> {
  if (origin.file === undefined) return undefined;
  const info = await stat(origin.file).catch(() => undefined);
  if (info?.isFile() !== true || info.size > 2 * 1024 * 1024) return undefined;
  const text = await readFile(origin.file, "utf8").catch(() => undefined);
  return text === undefined ? undefined : { path: origin.file, text };
}
