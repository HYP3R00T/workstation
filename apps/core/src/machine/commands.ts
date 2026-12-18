// Which command-line programs an agent's shell can find: each name looked up on the PATH Core runs with, which the
// bash tool inherits. Nothing is run; a program is found when an executable file of that name is on the PATH.
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";

/** Programs agents commonly reach for, by what they are for. */
export const COMMON_COMMANDS: readonly { name: string; for: string }[] = [
  { name: "git", for: "Version control" },
  { name: "gh", for: "GitHub: pull requests, issues, checks" },
  { name: "node", for: "JavaScript runtime" },
  { name: "pnpm", for: "JavaScript packages" },
  { name: "npm", for: "JavaScript packages" },
  { name: "bun", for: "JavaScript runtime and packages" },
  { name: "python3", for: "Python" },
  { name: "uv", for: "Python packages and environments" },
  { name: "cargo", for: "Rust" },
  { name: "go", for: "Go" },
  { name: "rg", for: "Fast search in files" },
  { name: "fd", for: "Fast file finding" },
  { name: "jq", for: "JSON on the command line" },
  { name: "curl", for: "Web requests" },
  { name: "ffmpeg", for: "Video and audio" },
  { name: "magick", for: "Images" },
  { name: "docker", for: "Containers" },
  { name: "sqlite3", for: "SQLite databases" },
  { name: "rtk", for: "Shorter command output" },
];

export type FoundCommand = {
  name: string;
  for: string;
  /** Where it is, when found. */
  path?: string;
};

/** Looks each name up on `pathVariable` (Core's own PATH by default), first match wins. */
export async function findCommands(
  commands: readonly { name: string; for: string }[] = COMMON_COMMANDS,
  pathVariable: string = process.env.PATH ?? "",
): Promise<FoundCommand[]> {
  const folders = pathVariable
    .split(delimiter)
    .filter((folder) => folder !== "");
  return Promise.all(
    commands.map(async (command) => {
      for (const folder of folders) {
        const candidate = join(folder, command.name);
        const ok = await access(candidate, constants.X_OK).then(
          () => true,
          () => false,
        );
        if (ok) return { ...command, path: candidate };
      }
      return { ...command };
    }),
  );
}
