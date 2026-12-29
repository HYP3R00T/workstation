// Building from the source, apart from the owner's things: what is run here may have been written by agents, so it runs
// inside the fence with only the build open to it, a home folder of its own and the system's programs. update.ts builds
// Core this way, and desktop-build.ts the desktop app.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import type { App } from "../../base/storage/app.ts";
import { fenced } from "../../safety/fence/fence.ts";

const LONG = 30 * 60 * 1000;

/** The environment of a build: none of the owner's settings or programs, which agents can change. */
export const buildEnv = (app: App): Record<string, string> => ({
  PATH: [
    dirname(process.execPath),
    dirname(app.pnpm),
    ...["/usr/local/bin", "/usr/bin", "/bin"],
  ].join(delimiter),
  HOME: join(app.build, "home"),
  TMPDIR: join(app.build, "tmp"),
  LANG: "C.UTF-8",
  CI: "true",
  pnpm_config_store_dir: app.store,
  ...Object.fromEntries(
    ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "XDG_RUNTIME_DIR"].flatMap(
      (name) => {
        const value = process.env[name];
        return value === undefined ? [] : [[name, value]];
      },
    ),
  ),
});

/** Runs a program of a build, which may change only `open`. */
export const inBuild = (
  app: App,
  [program, ...args]: [string, ...string[]],
  open: readonly string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): string =>
  execFileSync(...fenced(program, args, { open }), {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    timeout: LONG,
    cwd: options.cwd ?? app.root,
    env: { ...buildEnv(app), ...options.env },
  }).trim();

export const inRepository = (app: App, args: string[]) =>
  inBuild(app, ["git", "--git-dir", app.repository, ...args], [app.repository]);

/** A commit's source in the build's folder, with its packages installed. */
export function layOut(app: App, commit: string): string {
  const source = join(app.build, "source");
  rmSync(app.build, { recursive: true, force: true });
  for (const path of [
    source,
    ...[join(app.build, "home"), join(app.build, "tmp")],
  ])
    mkdirSync(path, { recursive: true, mode: 0o700 });
  inBuild(
    app,
    [
      ...["git", "--git-dir", app.repository, "--work-tree", source],
      ...["checkout", "--force", commit, "--", "."],
    ] as [string, ...string[]],
    [app.build],
    { env: { GIT_INDEX_FILE: join(app.build, "index") } },
  );
  inBuild(
    app,
    [app.pnpm, "install", "--frozen-lockfile", "--prefer-offline"],
    [app.build, app.store],
    { cwd: source },
  );
  return source;
}
