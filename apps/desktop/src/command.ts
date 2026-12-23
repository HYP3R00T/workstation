// Runs the command `workstation`, which is the only way the app finds, starts, checks and signs in to Core.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { COMMAND, HOME, IS_USUAL } from "./places.ts";

/** By its whole path: the first folders of PATH are often the owner's, where an agent can put programs. */
const SYSTEMD_RUN = "/usr/bin/systemd-run";

export type Step = { step: string; done?: number; total?: number };
type Last = { ok: boolean; error?: string; detail?: string };

export type Status = {
  protocol: number;
  core: { installed?: string; running: boolean; url?: string };
  web: { on: boolean; url?: string };
  desktop: { installed?: string; available?: string };
  addresses: string[];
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

/** Runs a program that speaks as the command does, and gives its last line. Throws with its words when it failed. */
export function run<T>(
  program: string,
  args: readonly string[],
  onStep: (step: Step) => void = () => {},
): Promise<T & Last> {
  return new Promise((done, fail) => {
    const child = spawn(program, [...args, "--json"], {
      env: environment(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let noise = "";
    createInterface({ input: child.stdout }).on("line", (line) => {
      const said = readLine(line);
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
    child.once("exit", () =>
      setTimeout(
        () => fail(new Error(noise.trim() || "Workstation gave no answer.")),
        200,
      ),
    );
  });
}

const workstation = <T>(...args: string[]) => run<T>(COMMAND, args);

export const status = () => workstation<Status>("status");

/** A link that signs this app in, once. `address` is another Workstation of this computer's. */
export async function signInLink(
  origin: string,
  address?: string,
): Promise<string> {
  const { url } = await workstation<{ url: string }>(
    ...["login", "--for", "desktop"],
    ...(address === undefined ? [] : [`--address=${address}`]),
  );
  // The link of another Workstation says its own address, which may be the other of its two.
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
    spawn(SYSTEMD_RUN, [...group, "/usr/bin/true"], { stdio: "ignore" })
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
