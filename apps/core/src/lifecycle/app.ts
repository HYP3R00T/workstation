// The installed app as programs apart from Core handle it: which version runs, starting it, and telling whether it runs
// well. Moving it to another version is update.ts, taking it away uninstall.ts.

import { chmodSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { rename } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { originAt, PAGE_PORT } from "../shared/address.ts";
import { quote } from "../shared/shell.ts";
import { type App, appAt } from "../storage/app.ts";
import { type Home, isUsual, writePrivateFile } from "../storage/home.ts";
import { webIsOn } from "../storage/web-switch.ts";
import { workOf } from "./memory.ts";
import { hasService, stopService } from "./service.ts";
import {
  healthy,
  launch,
  type Running,
  runningCore,
  stopCore,
} from "./swap.ts";

/** What the owner types. Going back runs the version from before: the newest may be too broken for it. */
const commandText = (home: Home) => `#!/bin/sh
# Workstation: \`workstation help\` says what it does. Agents cannot change this file, nor what it starts.
app=${quote(home.app)}
${isUsual(home) ? "" : `export WORKSTATION_HOME=${quote(home.root)}\n`}at=current
[ "\${1:-}" = back ] && [ -e "$app/previous/bin/workstation" ] && at=previous
exec "$app/$at/bin/workstation" "$@"
`;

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

/**
 * Whether a start hangs: it has not worked at all for `after`. Node can wait for itself forever while it ends
 * (process.exit, or an error nothing catches), when a thread beside it asks for memory just then.
 */
function hangs(pid: number, after = 30_000): () => boolean {
  let work = workOf(pid);
  let since = Date.now();
  return () => {
    const now = workOf(pid);
    if (now === undefined || now !== work) {
      work = now;
      since = Date.now();
    }
    return Date.now() - since > after;
  };
}

/** Starts the app's Core and waits until it and its page answer; gives what is wrong, if anything is. */
export async function startApp(
  home: Home,
  env: Record<string, string | undefined> = process.env,
  before?: Running,
  /** It ends early when Core does; what is new in the data can take its time. */
  patience = 5 * 60_000,
): Promise<string | undefined> {
  const how = coreOf(home, env);
  const child = launch(how, home);
  const stuck = child?.pid === undefined ? () => false : hangs(child.pid);
  const problem = await healthy(home, before, patience, () => {
    if (child === undefined) return false;
    // By itself, or by a signal, such as from a crash.
    if (child.exitCode !== null || child.signalCode !== null) return true;
    // It does not hear a polite signal either.
    return stuck() && child.kill("SIGKILL");
  });
  // One that is still starting would go on with the data after it was given to another version.
  if (problem !== undefined && runningCore(home) === undefined) {
    if (how.service) stopService();
    else if (child?.pid !== undefined) await stopCore({ pid: child.pid });
  }
  if (problem !== undefined || !webIsOn(home.root)) return problem;
  return pageProblem(pageOf(env)).catch((error) => String(error));
}

/** Whether a Core was started from the app. */
export const isApp = (core: Running, home: Home): boolean =>
  core.command.some((part) => part.startsWith(`${home.app}/`));
