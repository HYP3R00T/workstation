// `list_files` and `search_files`: read-only looking around in the folders of the conversation's project, without a
// shell. Every path is resolved to its real place first and refused unless it lies inside one of those folders, so a
// link or a `..` cannot lead out. The folders come from a lookup Core installs; with none, there is nothing to look in.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { defineTool } from "@earendil-works/pi-durable";
import { num, obj, opt, str } from "@earendil-works/pi-schema";

export const LIST_TOOL = "list_files";
export const SEARCH_TOOL = "search_files";

/** Core sets this when it starts; the default knows no folders. */
export const projectFolders: {
  lookup: (conversationId: number) => readonly string[];
} = { lookup: () => [] };

const SKIPPED = new Set([".git", "node_modules", ".venv", "dist", "target"]);
const MAX_LISTED = 300;
const MAX_FILE_BYTES = 1_000_000;
const MAX_FILES = 5000;
const MAX_MATCHES = 100;

const inside = (root: string, path: string) =>
  path === root || path.startsWith(root + sep);

/** The real path of `path` (relative to the first folder, or absolute) when it lies in a project folder; else why not. */
export async function confine(
  folders: readonly string[],
  path: string | undefined,
): Promise<{ real: string; root: string } | { error: string }> {
  if (folders.length === 0)
    return { error: "This conversation has no project folder." };
  for (const folder of folders) {
    let root: string;
    try {
      root = await realpath(folder);
    } catch {
      continue;
    }
    const target =
      path === undefined || path === ""
        ? root
        : isAbsolute(path)
          ? path
          : resolve(root, path);
    let real: string;
    try {
      real = await realpath(target);
    } catch {
      continue;
    }
    if (inside(root, real)) return { real, root };
  }
  return { error: `"${path ?? ""}" is not inside the project's folders.` };
}

const text = (output: string, isError = false) => ({
  output: [{ type: "text" as const, text: output }],
  ...(isError ? { isError: true } : {}),
});

export const listTool = defineTool({
  name: LIST_TOOL,
  description:
    "List the files and folders directly inside a folder of the project (default: the project folder). Folders end with a slash. Read-only.",
  parameters: obj({
    path: opt(
      str({ description: "The folder, relative to the project folder." }),
    ),
  }),
  replay: "safe",
  async execute(args, api) {
    const found = await confine(
      projectFolders.lookup(api.conversationId),
      args.path,
    );
    if ("error" in found) return text(found.error, true);
    let entries: { name: string; isDirectory(): boolean }[];
    try {
      entries = await readdir(found.real, { withFileTypes: true });
    } catch {
      return text("That is not a folder that can be listed.", true);
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const lines = entries
      .slice(0, MAX_LISTED)
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
    const more = entries.length - lines.length;
    return text(
      lines.length === 0
        ? "(empty)"
        : [...lines, ...(more > 0 ? [`… ${more} more`] : [])].join("\n"),
    );
  },
});

/** The files under `dir`, depth first, skipping folders that are not source and links that leave `root`. */
async function* walk(root: string, dir: string): AsyncGenerator<string> {
  let entries: { name: string; isDirectory(): boolean; isFile(): boolean }[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIPPED.has(entry.name)) continue;
      yield* walk(root, join(dir, entry.name));
    } else if (entry.isFile()) yield join(dir, entry.name);
  }
}

export const searchTool = defineTool({
  name: SEARCH_TOOL,
  description:
    "Search the text of files in the project folder (or a folder of it) for a regular expression, case-insensitive. Gives path:line: text for up to 100 matches. Skips .git, node_modules, large and binary files. Read-only.",
  parameters: obj({
    pattern: str({ description: "A regular expression, such as TODO|FIXME." }),
    path: opt(
      str({ description: "A folder or file, relative to the project folder." }),
    ),
    max_matches: opt(num({ description: "At most this many, up to 100." })),
  }),
  replay: "safe",
  async execute(args, api) {
    const found = await confine(
      projectFolders.lookup(api.conversationId),
      args.path,
    );
    if ("error" in found) return text(found.error, true);
    let pattern: RegExp;
    try {
      pattern = new RegExp(args.pattern, "i");
    } catch {
      return text("That is not a valid regular expression.", true);
    }
    const limit = Math.min(MAX_MATCHES, Math.max(1, args.max_matches ?? 50));
    const start = await stat(found.real);
    const files = start.isDirectory()
      ? walk(found.root, found.real)
      : (async function* () {
          yield found.real;
        })();
    const hits: string[] = [];
    let looked = 0;
    for await (const file of files) {
      if (++looked > MAX_FILES) break;
      let body: string;
      try {
        // A link may point out of the folder: only files whose real path is inside are read.
        if (!inside(found.root, await realpath(file))) continue;
        if ((await stat(file)).size > MAX_FILE_BYTES) continue;
        body = await readFile(file, "utf8");
      } catch {
        continue;
      }
      if (body.includes("\0")) continue;
      const lines = body.split("\n");
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index] ?? "";
        if (!pattern.test(line)) continue;
        hits.push(
          `${relative(found.root, file)}:${index + 1}: ${line.trim().slice(0, 200)}`,
        );
        if (hits.length >= limit) break;
      }
      if (hits.length >= limit) break;
    }
    return text(
      hits.length === 0
        ? "No matches."
        : [
            ...hits,
            ...(hits.length >= limit ? [`(stopped at ${limit} matches)`] : []),
          ].join("\n"),
    );
  },
});
