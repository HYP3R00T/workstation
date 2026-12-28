// Open in terminal / Open in editor: the terminal apps and editors found on Core's PATH, and starting one in a folder.
// Each app is started directly with its arguments (no shell parses them), detached, so it outlives the request and Core.
// An editor that runs inside a terminal (Neovim, Helix) is started in the chosen terminal. Herdr is asked for a space in
// the folder instead (`herdr.ts`).

import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { RequestError } from "../../base/shared/errors.ts";
import { systemProgram } from "../../base/shared/system-programs.ts";
import { findCommands } from "./commands.ts";
import { HERDR, openInHerdr } from "./herdr.ts";

export type OpenApp = {
  id: string;
  name: string;
  /** Runs inside a terminal app. */
  inTerminal?: boolean;
};

type Launch = {
  /** The arguments that open `folder`, and a file in it. */
  open: (folder: string, file?: string) => string[];
  /** The arguments that run `command` in `folder`, for a terminal. */
  run?: (folder: string, command: readonly string[]) => string[];
};

const TERMINALS: readonly (OpenApp & Launch)[] = [
  {
    id: "ghostty",
    name: "Ghostty",
    open: (folder) => [`--working-directory=${folder}`],
    run: (folder, command) => [
      `--working-directory=${folder}`,
      "-e",
      ...command,
    ],
  },
  {
    id: "kitty",
    name: "kitty",
    open: (folder) => ["--directory", folder],
    run: (folder, command) => ["--directory", folder, ...command],
  },
  {
    id: "alacritty",
    name: "Alacritty",
    open: (folder) => ["--working-directory", folder],
    run: (folder, command) => ["--working-directory", folder, "-e", ...command],
  },
  {
    id: "foot",
    name: "foot",
    open: (folder) => [`--working-directory=${folder}`],
    run: (folder, command) => [`--working-directory=${folder}`, ...command],
  },
  {
    id: "wezterm",
    name: "WezTerm",
    open: (folder) => ["start", "--cwd", folder],
    run: (folder, command) => ["start", "--cwd", folder, "--", ...command],
  },
  {
    id: "gnome-terminal",
    name: "GNOME Terminal",
    open: (folder) => [`--working-directory=${folder}`],
    run: (folder, command) => [
      `--working-directory=${folder}`,
      "--",
      ...command,
    ],
  },
  {
    id: "konsole",
    name: "Konsole",
    open: (folder) => ["--workdir", folder],
    run: (folder, command) => ["--workdir", folder, "-e", ...command],
  },
  // Last, so that it is used without being chosen only where there is no other.
  { id: HERDR, name: "Herdr", open: () => [] },
];

const withFile = (folder: string, file?: string) =>
  file === undefined ? [folder] : [folder, file];
const alone = (_folder: string, file = ".") => [file];

const EDITORS: readonly (OpenApp & Launch)[] = [
  { id: "code", name: "VS Code", open: withFile },
  { id: "cursor", name: "Cursor", open: withFile },
  { id: "zed", name: "Zed", open: withFile },
  { id: "codium", name: "VSCodium", open: withFile },
  { id: "subl", name: "Sublime Text", open: withFile },
  { id: "nvim", name: "Neovim", inTerminal: true, open: alone },
  { id: "hx", name: "Helix", inTerminal: true, open: alone },
];

export type OpenInApps = { terminals: OpenApp[]; editors: OpenApp[] };

class OpenInError extends RequestError {}

const listing = ({ id, name, inTerminal }: OpenApp): OpenApp => ({
  id,
  name,
  ...(inTerminal === true ? { inTerminal } : {}),
});

/** The terminal apps and editors on Core's PATH, in the order above. */
export async function findOpenInApps(): Promise<OpenInApps> {
  const found = async (apps: readonly (OpenApp & Launch)[]) => {
    const looked = await findCommands(
      apps.map((app) => ({ name: app.id, for: app.name })),
    );
    return apps
      .filter((_, index) => looked[index]?.path !== undefined)
      .map(listing);
  };
  const [terminals, editors] = await Promise.all([
    found(TERMINALS),
    found(EDITORS),
  ]);
  return { terminals, editors };
}

/**
 * Opens `folder` in the terminal or editor `app` (an id from `findOpenInApps`), or the first one found when `app` is
 * empty. `terminal` is the terminal a terminal editor runs in; an editor opens `file` in the folder too.
 */
export async function openIn(
  kind: "terminal" | "editor",
  folder: string,
  app: string,
  terminal: string,
  file?: string,
): Promise<OpenApp> {
  const found = await stat(folder).catch(() => undefined);
  if (found === undefined || !found.isDirectory())
    throw new OpenInError(400, `There is no folder at ${folder}.`);
  needScreen();
  const apps = await findOpenInApps();
  if (kind === "terminal") {
    const terminalApp = choose(apps.terminals, terminal);
    if (terminalApp === undefined)
      throw new OpenInError(404, "No terminal app was found on this machine.");
    await startTerminal(terminalApp.id, folder);
    return terminalApp;
  }
  return startEditor(apps, folder, app, terminal, (editor) =>
    editor.open(folder, file),
  );
}

/**
 * Opens one file in the editor, for an agent. Only the file, and from the home folder, which agents cannot write: an
 * editor given a folder may run what that folder says, such as a task, and an agent could have written it there.
 */
export async function openFile(
  file: string,
  app: string,
  terminal: string,
): Promise<OpenApp> {
  needScreen();
  return startEditor(await findOpenInApps(), homedir(), app, terminal, () => [
    file,
  ]);
}

/** Without a way to the screen every app would end at once, and nobody would know why. */
function needScreen(): void {
  const { WAYLAND_DISPLAY, DISPLAY } = process.env;
  if (process.platform === "linux" && !WAYLAND_DISPLAY && !DISPLAY)
    throw new OpenInError(
      409,
      "Workstation cannot open windows here: it has no way to the screen. Workstation Dev never has one.",
    );
}

const choose = (list: OpenApp[], wanted: string) =>
  list.find((item) => item.id === wanted) ?? list[0];

/** Opens the terminal app `id` in `folder`, running `command` when there is one. */
async function startTerminal(
  id: string,
  folder: string,
  command?: readonly string[],
): Promise<void> {
  if (id === HERDR)
    return openInHerdr(folder, command, () => start(HERDR, [], folder));
  const launch = TERMINALS.find((item) => item.id === id);
  const args =
    command === undefined
      ? launch?.open(folder)
      : launch?.run?.(folder, command);
  start(id, args ?? [], folder);
}

async function startEditor(
  apps: OpenInApps,
  folder: string,
  app: string,
  terminal: string,
  argsFor: (editor: Launch) => string[],
): Promise<OpenApp> {
  const editor = choose(apps.editors, app);
  const launch = EDITORS.find((item) => item.id === editor?.id);
  if (editor === undefined || launch === undefined)
    throw new OpenInError(404, "No editor was found on this machine.");
  const args = argsFor(launch);
  if (editor.inTerminal !== true) {
    start(editor.id, args, folder);
    return editor;
  }
  const host = choose(apps.terminals, terminal);
  if (host === undefined)
    throw new OpenInError(
      404,
      `${editor.name} runs in a terminal, and no terminal app was found.`,
    );
  await startTerminal(host.id, folder, [editor.id, ...args]);
  return editor;
}

function start(program: string, args: readonly string[], cwd: string): void {
  // The system's own before one of the same name in a folder agents can write.
  const child = spawn(systemProgram(program) ?? program, args, {
    cwd,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", () => undefined);
  child.unref();
}
