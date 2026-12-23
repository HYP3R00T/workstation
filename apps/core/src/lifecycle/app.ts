// The installed app as programs apart from Core handle it: which version runs, starting it, and telling whether it runs
// well. Moving it to another version is update.ts, taking it away uninstall.ts.
import { chmodSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { rename } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { originAt, PAGE_PORT } from "../shared/address.ts";
import { type App, appAt } from "../storage/app.ts";
import { type Home, isUsual, writePrivateFile } from "../storage/home.ts";
import { webIsOn } from "../storage/web-switch.ts";
import { hasService } from "./service.ts";
import { healthy, launch, type Running } from "./swap.ts";

/** What the owner types. Going back runs the version from before: the newest may be too broken for it. */
const commandText = (home: Home) => `#!/bin/sh
# Workstation: \`workstation help\` says what it does. Agents cannot change this file, nor what it starts.
app=${quote(home.app)}
${isUsual(home) ? "" : `export WORKSTATION_HOME=${quote(home.root)}\n`}at=current
[ "\${1:-}" = back ] && [ -e "$app/previous/bin/workstation" ] && at=previous
exec "$app/$at/bin/workstation" "$@"
`;
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export async function writeCommand(home: Home): Promise<void> {
  mkdirSync(dirname(home.command), { recursive: true });
  await writePrivateFile(home.command, commandText(home));
  chmodSync(home.command, 0o755);
}

/** Makes `folder` the version that runs, and `before` the one to go back to. */
export async function point(
  app: App,
  folder: string,
  before: string | undefined,
): Promise<void> {
  for (const [link, to] of [
    ["previous", before],
    ["current", folder],
  ] as const) {
    if (to === undefined) {
      rmSync(app[link], { force: true });
      continue;
    }
    const next = `${app[link]}.next`;
    rmSync(next, { force: true });
    symlinkSync(join("versions", basename(to)), next);
    await rename(next, app[link]);
  }
}

/** How the app's Core is started, with what of `env` is meant for it. */
function coreOf(
  home: Home,
  env: Record<string, string | undefined>,
): Omit<Running, "pid" | "url"> {
  const app = appAt(home.app);
  // What a watcher or a terminal's tools left there is not for it.
  const kept = Object.entries(env).filter(
    ([name, value]) =>
      value !== undefined &&
      !/^(WATCH_|npm_|pnpm_|PNPM_SCRIPT|MISE_TASK|NODE_CHANNEL|NODE_OPTIONS|WORKSTATION_SERVICE$|INIT_CWD$)/.test(
        name,
      ),
  ) as [string, string][];
  return {
    command: [join(app.current, "bin/workstation"), "run"],
    cwd: homedir(),
    env: {
      ...Object.fromEntries(kept),
      ...(isUsual(home) ? {} : { WORKSTATION_HOME: home.root }),
    },
    watched: false,
    service: isUsual(home) && hasService(),
  };
}

/** What is wrong with the page at `url`, or undefined when every file it names is there. */
export async function pageProblem(url: string): Promise<string | undefined> {
  const page = await fetch(url);
  const html = await page.text();
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
  if (!page.ok || !files.some((file) => file.endsWith(".js")))
    return `The page did not come (${page.status}).`;
  for (const file of files) {
    const answer = await fetch(new URL(file, url));
    if (!answer.ok || /html/.test(answer.headers.get("content-type") ?? ""))
      return `The page's ${file} did not come (${answer.status}).`;
  }
  return undefined;
}

/** Where the page is, for the owner. */
export const pageOf = (env: Record<string, string | undefined> = process.env) =>
  originAt(Number(env.WORKSTATION_WEB_PORT ?? PAGE_PORT));

/** Starts the app's Core and waits until it and its page answer; gives what is wrong, if anything is. */
export async function startApp(
  home: Home,
  env: Record<string, string | undefined> = process.env,
  before?: Running,
): Promise<string | undefined> {
  const child = launch(coreOf(home, env), home);
  const problem = await healthy(
    home,
    before,
    120_000,
    () => child !== undefined && child.exitCode !== null,
  );
  if (problem !== undefined || !webIsOn(home.root)) return problem;
  return pageProblem(pageOf(env)).catch((error) => String(error));
}

/** Whether a Core was started from the app. */
export const isApp = (core: Running, home: Home): boolean =>
  core.command.some((part) => part.startsWith(`${home.app}/`));
