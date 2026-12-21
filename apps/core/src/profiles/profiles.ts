// Profiles: the named bundles a conversation runs as. A profile is an agent file (Markdown with frontmatter, the
// format `.agents/agents` uses) that says who the agent is, which tools it has, who it may start and what its
// children run as. Athena, a project's coordinator and a worker are the profiles in this folder; nothing else in
// Core knows what they are told or which tools they get. A persona the owner picks with `#name` is the same kind of
// file, found on the machine (src/agents). The design note is docs/discovery/primitives.md.
import { readFileSync } from "node:fs";
import { listOf } from "../agents/scan.ts";
import { parseFrontmatter } from "../skills/frontmatter.ts";

export type Profile = {
  name: string;
  description: string;
  /** Tools (or groups) switched on for it unless its own switches say otherwise. */
  on?: readonly string[];
  /**
   * Tools (or groups) switched off for it unless its own switches say otherwise. A default, never a limit: the owner
   * can switch any of them on for the conversation. `disallowedTools:` in a file means the same.
   */
  off?: readonly string[];
  /** Who it may start: nobody's list in its prompt ("none"), every agent found ("all"), or these names. */
  agents: "none" | "all" | readonly string[];
  /** The profile its children run as. A profile with workers keeps its own switches for them. */
  workers?: string;
  /** An outside program that does the work in place of a model, such as `claude-code`. */
  runsOn?: string;
  /** Its instructions, with `{variables}`. */
  body: string;
};

/** What a profile's file says, or undefined when it is not a profile (no frontmatter, or no name). */
export function parseProfile(text: string): Profile | undefined {
  const parsed = parseFrontmatter(text);
  const name = parsed?.fields.name?.trim();
  if (parsed === undefined || name === undefined || name === "")
    return undefined;
  const list = (key: string) => listOf(parsed.fields[key]);
  const agents = list("agents");
  const one = (key: string) => {
    const value = parsed.fields[key]?.trim();
    return value === undefined || value === "" ? undefined : value;
  };
  const off = [...(list("off") ?? []), ...(list("disallowedTools") ?? [])];
  const on = list("on");
  const workers = one("workers");
  const runsOn = one("runs_on");
  return {
    name,
    description: parsed.fields.description?.trim() ?? "",
    ...(on === undefined ? {} : { on }),
    ...(off.length === 0 ? {} : { off }),
    agents: startsOf(agents),
    ...(workers === undefined ? {} : { workers }),
    ...(runsOn === undefined ? {} : { runsOn }),
    body: parsed.body.trim(),
  };
}

/** An `agents:` line as who may be started: `all`, `none` (also when absent), or the names. */
export function startsOf(
  agents: readonly string[] | undefined,
): Profile["agents"] {
  if (agents === undefined || agents.length === 0) return "none";
  if (agents.length === 1 && agents[0] === "all") return "all";
  if (agents.length === 1 && agents[0] === "none") return "none";
  return agents;
}

const load = (file: string): Profile => {
  const profile = parseProfile(
    readFileSync(new URL(file, import.meta.url), "utf8"),
  );
  if (profile === undefined) throw new Error(`${file} is not a profile.`);
  return profile;
};

/** The profiles that ship with Core, by name. */
const BUILTIN = {
  athena: load("./athena.md"),
  coordinator: load("./coordinator.md"),
  worker: load("./worker.md"),
  "claude-code": load("./claude-code.md"),
  codex: load("./codex.md"),
  antigravity: load("./antigravity.md"),
} satisfies Record<string, Profile>;

export type ProfileName = keyof typeof BUILTIN;

/** The owner's own files that replace a built-in profile, by name. */
let replaced: ReadonlyMap<string, Profile> = new Map();

/**
 * Takes the owner's agent files that have a built-in profile's name: each replaces that profile from now on. Core
 * calls this whenever it has read the owner's agents folder.
 */
export function replaceProfiles(
  files: readonly {
    name: string;
    description: string;
    instructions: string;
    disallowedTools?: readonly string[] | undefined;
    on?: readonly string[] | undefined;
    off?: readonly string[] | undefined;
    agents?: readonly string[] | undefined;
    workers?: string | undefined;
    runsOn?: string | undefined;
  }[],
): void {
  replaced = new Map(
    files
      .filter((file) => file.name in BUILTIN)
      .map((file) => [
        file.name,
        {
          name: file.name,
          description: file.description,
          ...(file.on === undefined ? {} : { on: file.on }),
          ...(() => {
            const off = [...(file.off ?? []), ...(file.disallowedTools ?? [])];
            return off.length === 0 ? {} : { off };
          })(),
          agents: startsOf(file.agents),
          ...(file.workers === undefined ? {} : { workers: file.workers }),
          ...(file.runsOn === undefined ? {} : { runsOn: file.runsOn }),
          body: file.instructions,
        },
      ]),
  );
}

/** The global coordinator's operating.md (src/conversation/coordinator-files.ts), which stands in for athena.md. */
let operating: Profile | undefined;

/**
 * Takes the text of the global coordinator's operating.md, or undefined when there is none or it is not a profile:
 * from then on it is her profile, unless the owner's agents folder has an `athena` file, which still wins.
 */
export function setOperating(text: string | undefined): void {
  const next = text === undefined ? undefined : parseProfile(text);
  if (next === undefined) {
    operating = undefined;
    return;
  }
  // The same text keeps the same object, so `profile === PROFILES.athena` holds across reads.
  if (
    operating !== undefined &&
    JSON.stringify(operating) === JSON.stringify(next)
  )
    return;
  operating = next;
}

/**
 * Runs `work` with `text` standing in for operating.md, then puts the real one back; for a preview of an unsaved
 * change. `work` must not await, so nothing else runs with the stand-in.
 */
export function withOperating<T>(text: string | undefined, work: () => T): T {
  if (text === undefined) return work();
  const real = operating;
  const stand = parseProfile(text);
  if (stand !== undefined) operating = stand;
  try {
    return work();
  } finally {
    operating = real;
  }
}

const current = (name: ProfileName): Profile =>
  replaced.get(name) ??
  (name === "athena" ? operating : undefined) ??
  BUILTIN[name];

/** The profiles a conversation can run as by what it is: Core's own, or the owner's file of the same name. */
export const PROFILES = {
  get athena(): Profile {
    return current("athena");
  },
  get coordinator(): Profile {
    return current("coordinator");
  },
  get worker(): Profile {
    return current("worker");
  },
  get "claude-code"(): Profile {
    return current("claude-code");
  },
  get codex(): Profile {
    return current("codex");
  },
  get antigravity(): Profile {
    return current("antigravity");
  },
};

/** The file a built-in profile is written in, for whoever wants to read it. */
export const profileFile = (name: ProfileName): string =>
  new URL(`./${name}.md`, import.meta.url).pathname;

/** The built-in profiles that run on an outside program, by that program's ID. */
export const OUTSIDE: ReadonlyMap<string, Profile> = new Map(
  Object.values(BUILTIN)
    .filter((profile: Profile) => profile.runsOn !== undefined)
    .map((profile) => [profile.runsOn as string, profile]),
);

/**
 * A profile's instructions with its variables filled in. `{name}` takes the variable's value; one that is not given
 * stays as written. A line that starts with `{if name}` is kept, without that mark, only when the variable is set and
 * not empty; one that starts with `{if !name}` only when it is not.
 */
export function renderProfile(
  profile: Pick<Profile, "body">,
  variables: Readonly<Record<string, string | undefined>>,
): string {
  const has = (name: string) => (variables[name] ?? "") !== "";
  return profile.body
    .split("\n")
    .flatMap((line) => {
      const condition = /^\s*\{if (!?)([a-z][a-z0-9_.]*)\}\s?/.exec(line);
      if (condition === null) return [line];
      const keep = has(condition[2] ?? "") !== (condition[1] === "!");
      return keep ? [line.slice(condition[0].length)] : [];
    })
    .join("\n")
    .replace(/\{([a-z][a-z0-9_.]*)\}/g, (whole, name: string) =>
      Object.hasOwn(variables, name) ? (variables[name] ?? "") : whole,
    )
    .trim();
}

/**
 * The tool names a profile's list stands for: a tool's own name, or every tool of a group named by its ID.
 * `groupTools` gives a group's tools, or undefined when the name is not a group.
 */
export function expandTools(
  names: readonly string[] | undefined,
  groupTools: (id: string) => readonly string[] | undefined,
): Set<string> {
  const out = new Set<string>();
  for (const name of names ?? []) {
    const group = groupTools(name);
    if (group === undefined) out.add(name);
    else for (const tool of group) out.add(tool);
  }
  return out;
}
