// Runs the command `workstation`, which is the only way the app finds, starts, checks and signs in to Core.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { COMMAND, HOME, IS_USUAL, log } from "../places.ts";

/** By its whole path: the first folders of PATH are often the owner's, where an agent can put programs. */
const SYSTEMD_RUN = "/usr/bin/systemd-run";

export type Step = { step: string; done?: number; total?: number };
type Last = { ok: boolean; error?: string; detail?: string };

export type Status = {
  protocol: number;
  /** An update runs, which stops Core for a moment. Commands from before this say nothing of it. */
  updating?: boolean;
  core: { installed?: string; running: boolean; url?: string };
  web: { on: boolean; url?: string };
  desktop: { installed?: string; available?: string };
};

/** What programs started from here get: the app's own environment without what Electron put there. */
function environment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (/^(ELECTRON_|CHROME_DESKTOP$|WORKSTATION_HOME$)/.test(name))
      delete env[name];
  return IS_USUAL ? env : { ...env, WORKSTATION_HOME: HOME };
}

export const isInstalled = (): boolean => existsSync(COMMAND);

/** Reads a line of the command's; undefined for what is no answer. */
export function readLine(line: string): (Step & Partial<Last>) | undefined {
  try {
    const said = JSON.parse(line) as unknown;
    return typeof said === "object" && said !== null
      ? (said as Step & Partial<Last>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** What a program said as it failed. Its own Node needs a library that a small system may not have. */
export const why = (noise: string): string =>
  noise.includes("libatomic.so.1")
    ? "The library libatomic is missing on this computer. Install the package libatomic1 (Ubuntu, Debian) or libatomic (Fedora), then try again."
    : noise.trim();

/** For what the command only looks up. An install, an update or a start may take as long as it needs. */
const ANSWERS_WITHIN_MS = 20_000;

/**
 * Runs a program that speaks as the command does, and gives its last line. Throws with its words when it failed, and
 * ends it when it has none `within` that time.
 */
export function run<T>(
  program: string,
  args: readonly string[],
  onStep: (step: Step) => void = () => {},
  within?: number,
): Promise<T & Last> {
  return new Promise<T & Last>((done, fail) => {
    const child = spawn(program, [...args, "--json"], {
      env: environment(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const late =
      within === undefined
        ? undefined
        : setTimeout(() => {
            fail(
              new Error(
                `Workstation did not answer within ${within / 1000} seconds. The computer may be busy. If it stays so, run in a terminal: workstation ${args[0]}`,
              ),
            );
            child.kill("SIGKILL");
          }, within);
    let noise = "";
    createInterface({ input: child.stdout }).on("line", (line) => {
      const said = readLine(line);
      if (typeof said?.ok === "boolean") clearTimeout(late);
      // The last line, and not the program's end, which can come seconds later.
      if (said?.ok === true) done(said as unknown as T & Last);
      else if (said?.ok === false)
        fail(new Error(said.error ?? said.detail ?? "It did not work."));
      else if (typeof said?.step === "string") onStep(said);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      noise = (noise + text).slice(-1000);
    });
    child.once("error", fail);
    // Not `close`: Core, which it may start, can hold these lines open. What was printed last is read first.
    child.once("exit", () => {
      clearTimeout(late);
      setTimeout(
        () => fail(new Error(why(noise) || "Workstation gave no answer.")),
        200,
      );
    });
  }).catch((error) => {
    log.add(`the command ${named(args)} failed`, error);
    throw error;
  });
}

/** What the command was asked, also behind systemd-run and the program's path. */
const named = (args: readonly string[]) =>
  args.includes("--") ? args[args.indexOf("--") + 2] : args[0];

const workstation = <T>(...args: string[]) =>
  run<T>(COMMAND, args, undefined, ANSWERS_WITHIN_MS);

export const status = () => workstation<Status>("status");

/** A link that signs this app in, once. */
export async function signInLink(origin: string): Promise<string> {
  const { url } = await workstation<{ url: string }>(
    ...["login", "--for", "desktop"],
  );
  // The link may say the other of its two addresses.
  const link = new URL(url);
  return `${origin}${link.pathname}${link.search}`;
}

/** In a group of its own where systemd can make one: closing or ending the app must not take Core along. */
export async function apart(
  program: string,
  args: readonly string[],
): Promise<[string, string[]]> {
  const group = ["--user", "--scope", "--quiet", "--collect", "--"];
  const works = await new Promise<boolean>((done) => {
    spawn(SYSTEMD_RUN, [...group, "/usr/bin/true"], {
      stdio: "ignore",
      timeout: 5000,
    })
      .once("error", () => done(false))
      .once("exit", (code) => done(code === 0));
  });
  return works
    ? [SYSTEMD_RUN, [...group, program, ...args]]
    : [program, [...args]];
}

export async function start(onStep: (step: Step) => void): Promise<void> {
  await run(...(await apart(COMMAND, ["start"])), onStep);
}
