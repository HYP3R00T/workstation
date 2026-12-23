// The files that decide what runs later outside the fence, as the owner: the settings of the desktop, start files of
// shells, services, and folders whose programs the owner calls by name. Agents can only read them, as most of the home
// folder. When one asks to change such a place, the card says what a yes means. A studio never can.
//
// See docs/designs/safety.md.
import {
  existsSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { realSync, within } from "./guard.ts";

/** Folders of settings that name programs to run. */
const FOLDERS = [
  // Read by the desktop, systemd and D-Bus on every computer.
  ...[".config/autostart", ".config/environment.d", ".config/systemd"],
  ...[".local/share/applications", ".local/share/dbus-1"],
  ...[".local/share/systemd", ".local/bin"],
  // Hyprland, and where Omarchy looks for its files first.
  ...[".local/state/hypr", ".local/state/default"],
  ...[".config/default", ".config/hypr"],
  // The desktop, its bar and its start.
  ...[".config/omarchy", ".local/state/omarchy", ".config/uwsm"],
  ...[".config/sway", ".config/i3", ".config/niri", ".config/waybar"],
  ...[".config/kglobalaccel", ".config/plasma-workspace"],
  // Shells and terminals.
  ...[".zsh", ".oh-my-zsh", ".config/zsh", ".config/fish", ".bashrc.d"],
  ...[".config/alacritty", ".config/foot", ".config/ghostty", ".config/kitty"],
  ...[".config/wezterm", ".config/tmux", ".tmux", ".config/direnv"],
  ...[".config/atuin", ".config/mise"],
  // Editors and what is opened with them.
  ...[".vim", ".config/nvim", ".local/share/nvim", ".config/emacs", ".emacs.d"],
  ...[
    ".config/helix",
    ".config/zed",
    ".config/Code/User",
    ".vscode/extensions",
  ],
  ...[".config/yazi", ".config/lazygit", ".config/mpv"],
  // Git, ssh, and agents that run in a terminal.
  ...[".config/git", ".ssh", ".claude/hooks", ".pi/agent/extensions"],
  // Programs called by name.
  ...["bin", ".cargo/bin", ".deno/bin", ".bun/bin", "go/bin"],
  ...[".local/share/pnpm/bin", ".local/share/mise"],
];

const FILES = [
  ...[".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"],
  ...[".bash_aliases", ".inputrc", ".zshenv", ".zprofile", ".zshrc", ".zlogin"],
  ...[".zlogout", ".xprofile", ".xinitrc", ".xsession", ".xsessionrc"],
  ...[".tmux.conf", ".vimrc", ".gvimrc", ".emacs", ".gdbinit", ".envrc"],
  ...[".gitconfig", ".config/starship.toml", ".config/mimeapps.list"],
  ...[".config/xdg-terminals.list", ".claude/settings.json"],
  ...[".gnupg/gpg.conf", ".gnupg/gpg-agent.conf"],
];

/** Colours, often a link to the project that a theme is made in, which goes on being worked on. */
const COLOURS = "themes";

/** Where files are looked into for others that they read. */
const SETTINGS = [".config", ".zsh", ".tmux", ".vim", ".bashrc.d", ".ssh"];

const isFile = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** The folders of the owner's on PATH, but those a project brings. */
const called = (home: string): string[] =>
  (process.env.PATH ?? "")
    .split(delimiter)
    .filter(
      (path) =>
        path !== home && within(path, home) && !path.includes("/node_modules/"),
    );

const NAMES_ANOTHER =
  /(?:^|[\s;&|({])(?:source|\.|include|dofile|loadfile|path\s*=)(?=[\s("'])/i;

/** The files that a start file reads in turn, where it names them by a path in the home folder. */
function readBy(file: string, home: string): string[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .flatMap((line) =>
      NAMES_ANOTHER.test(line)
        ? [
            ...line
              .replace(/os\.getenv\(["']HOME["']\)\s*\.\.\s*["']/g, "~")
              .matchAll(/(?:~|\$HOME|\$\{HOME\}|\/)(?:\/?[\w.@+-]+)+/g),
          ]
            .map(([path]) => path.replace(/^(?:~|\$HOME|\$\{HOME\})/, home))
            .filter((path) => within(path, home) && isFile(path))
        : [],
    );
}

/** What a folder of settings holds: its text files, and where its links lead. */
function inside(folder: string, home: string, depth = 3): string[] {
  if (basename(folder) === COLOURS) return [];
  try {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const path = join(folder, entry.name);
      if (entry.isSymbolicLink())
        return [resolve(folder, readlinkSync(path))].filter(
          (to) => within(to, home) && existsSync(to),
        );
      if (entry.isDirectory())
        return depth === 0 ? [] : inside(path, home, depth - 1);
      return /(?:\.(?:sh|bash|zsh|lua|conf|vim)|^config)$/.test(entry.name)
        ? [path]
        : [];
    });
  } catch {
    return [];
  }
}

/** All such places that are known, there or not. */
function startPlaces(): string[] {
  const home = realSync(homedir());
  const at = (names: readonly string[]) =>
    names.map((name) => join(home, name));
  const found = new Set<string>();
  const add = (path: string) => {
    const real = realSync(path);
    if (found.has(real) || real === home || !within(real, home)) return;
    found.add(real);
    if (isFile(real)) for (const next of readBy(real, home)) add(next);
  };
  for (const file of at(FILES)) add(file);
  for (const folder of [...at(FOLDERS), ...called(home)]) {
    add(folder);
    // Only settings: what else a folder holds, such as an editor's extensions, names no file elsewhere.
    if (SETTINGS.some((name) => within(folder, join(home, name))))
      for (const path of inside(folder, home)) add(path);
  }
  return [...found];
}

/** Whether a change there could let a program start outside the fence. `path` may not be there yet. */
export const startsIn = (path: string): boolean =>
  /\/\.config\/[^/]+-flags\.conf$/.test(path) ||
  startPlaces().some((place) => within(path, place) || within(place, path));

/** Those in folders a studio may change: a yes to the folder was none to these. */
export const startsWithin = (folders: readonly string[]): string[] =>
  folders.length === 0
    ? []
    : startPlaces().filter(
        (place) =>
          existsSync(place) && folders.some((folder) => within(place, folder)),
      );
