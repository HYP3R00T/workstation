// Where agents, and what else runs in the fence, may change things. The rest of the owner's home folder, and of the
// computer, is there to read only. For another place an agent asks, on a card (agent/builtins/change). One switch of the
// owner's, off until they turn it on, opens their whole home folder to agents. What runs without a conversation, such as
// a hook, a widget or an MCP server, has neither.
//
// A project's own sandbox and a studio's are stricter, and the switch does not touch them (sandbox.ts).
import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  NotForAgents,
  type Rule,
  realSync,
  refuseGuarded,
  within,
} from "./guard.ts";

export type Reach = {
  /** The owner's switch: their whole home folder. */
  home: boolean;
  /** Workstation's own working folders and those of the projects. */
  folders: readonly string[];
  /** What the owner said yes to in one conversation. */
  given: (conversation: number) => readonly string[];
};

/** One per Core in this process, asked at every use, so a yes or the switch applies to the next command. */
const sources = new Set<() => Reach>();

/** Lets what runs in the fence change these until the returned function is called. */
export function holdReach(source: () => Reach): () => void {
  sources.add(source);
  return () => sources.delete(source);
}

export const homeNow = (): string => realSync(homedir());

/**
 * What everyday tools write in the home folder, measured with git, gh, mise, pnpm, npm, uv, prek and pi: only caches,
 * and what mise notes. Those of Bun, Cargo and Go were not measured. This is the one list of such places. A sandbox has
 * its own copies of the caches.
 */
const CACHES = [
  ".cache",
  ".npm",
  ".bun/install",
  ".cargo/git",
  ".cargo/registry",
  ".local/share/pnpm/store",
  ".local/state/pnpm",
  "go/pkg",
];
export const NOTES = [".local/state/mise"];
/** Where ssh writes down each computer it meets. The folder around it is closed. */
export const knownHosts = (): string => join(homeNow(), ".ssh/known_hosts");

/** What tools keep between runs. */
export function caches(): string[] {
  const pnpm = process.env.PNPM_HOME;
  return CACHES.map((name) => join(homeNow(), name))
    .concat(pnpm === undefined ? [] : [join(pnpm, "store")])
    .filter(isStill);
}

/**
 * Whether a path leads to itself. A folder is allowed as the place it was when the owner allowed it: put a link there
 * instead, and it is no longer allowed.
 */
export const isStill = (path: string): boolean =>
  existsSync(path) && realSync(path) === path;

/** Why nobody can let agents change this folder or file as a whole, as an end of a sentence. */
export const whyNever = (path: string): string | undefined =>
  isStill(path) ? whyClosed(path) : "it is a link, or is not there";

/** The same for a real path, which may not be there yet. */
export function whyClosed(path: string): string | undefined {
  if (within(homeNow(), path)) return "the whole home folder is in it";
  try {
    refuseGuarded(path, { change: true, whole: true });
    return undefined;
  } catch {
    return "Workstation's own files, or keys, are there";
  }
}

/** Whether it is one of the places that stay closed whatever is allowed around them. */
export function isGuarded(real: string): boolean {
  try {
    refuseGuarded(real, { change: true });
    return false;
  } catch {
    return true;
  }
}

/** The system's temporary folders, open to all. */
export const temps = (): string[] => [
  ...new Set(["/tmp", "/var/tmp", tmpdir()].filter(existsSync).map(realSync)),
];

/** Whether it lies in one, and not in a home folder that does. */
export const inTemp = (path: string, home = homeNow()): boolean =>
  !within(path, home) && temps().some((at) => within(path, at));

/** What the owner said yes to in a conversation, where it still is what it was. */
export const given = (conversation: number | undefined): string[] =>
  conversation === undefined
    ? []
    : [...sources]
        .flatMap((source) => source().given(conversation))
        .filter(isStill);

/**
 * The folders and files that may be changed, besides temporary ones. None lies in another. Without a conversation it is
 * what stays allowed: the switch and a yes are for agents.
 */
export function places(conversation?: number): string[] {
  const home = homeNow();
  const all = [...sources].map((source) => source());
  const found = [
    ...(conversation !== undefined && all.some((reach) => reach.home)
      ? [home]
      : []),
    ...caches(),
    ...NOTES.map((name) => join(home, name)),
    // Where the owner keeps temporary files in their home folder.
    realSync(tmpdir()),
    ...all.flatMap((reach) => reach.folders),
    ...given(conversation),
  ].filter((path) => isStill(path) && !inTemp(path, home));
  return outermost(found);
}

export const outermost = (paths: readonly string[]): string[] =>
  [...new Set(paths)].filter(
    (path, _at, all) =>
      !all.some((other) => other !== path && within(path, other)),
  );

/** Whether a real path may be changed, as far as this goes: what guard.ts closes stays closed. */
export const mayChange = (real: string, conversation?: number): boolean =>
  inTemp(real, homeNow()) ||
  places(conversation).some((at) => within(real, at));

/** The tool an agent asks with (agent/builtins/change). */
export const ASK_TO_CHANGE = "ask_to_change";
const ASK = `Agents can only read it. If the work needs a change there, ask the person with ${ASK_TO_CHANGE} and go on after their yes. Do not look for a way round it.`;

/** The same as a rule for the file tools (guard.ts). */
export const reachRule =
  (conversation: number | undefined): Rule =>
  (real, change) => {
    if (change && !mayChange(real, conversation))
      throw new NotForAgents(real, change, ASK);
  };

/** What programs say when they may not write somewhere. */
export const REFUSED =
  /Read-only file system|EROFS|os error 30\b|Device or resource busy|EBUSY/i;

/** Said after a command that was refused a place, so that the agent asks instead of giving up or looking on. */
export const whyReadOnly = (output: string): string | undefined =>
  REFUSED.test(output)
    ? `[A place this command writes to is for agents to read only. If the work needs it, ask the person with ${ASK_TO_CHANGE}, naming the file or folder, and go on after their yes. Do not look for a way round it.]`
    : undefined;
