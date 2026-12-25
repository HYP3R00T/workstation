// The tools that were made into one with others on 2026-12-25, and what still goes by their old names: switches, agent
// profiles, hooks, and instructions the owner or an agent wrote. See docs/designs/agents.md.

type Args = Readonly<Record<string, unknown>>;

const does =
  (...actions: string[]) =>
  (args: Args) =>
    actions.includes(String(args.action));

/** Each old name: the tool it is part of now, how to ask for it there, and which calls are its. */
const RENAMED: Readonly<
  Record<string, { now: string; as: string; is: (args: Args) => boolean }>
> = {
  admin_create: { now: "admin_organize", as: "create", is: does("create") },
  admin_rename: { now: "admin_organize", as: "rename", is: does("rename") },
  admin_update_project: {
    now: "admin_organize",
    as: "update",
    is: does("update"),
  },
  admin_delete: {
    now: "admin_organize",
    as: "delete",
    is: (args) => args.action === "delete" && args.ids === undefined,
  },
  admin_cleanup: {
    now: "admin_organize",
    as: "list_old, archive, or delete with ids",
    is: (args) =>
      does("list_old", "archive")(args) ||
      (args.action === "delete" && args.ids !== undefined),
  },
  admin_get_settings: { now: "admin_settings", as: "list", is: does("list") },
  admin_set_setting: { now: "admin_settings", as: "set", is: does("set") },
  admin_remember: { now: "admin_self", as: "remember", is: does("remember") },
  admin_forget: { now: "admin_self", as: "forget", is: does("forget") },
  admin_update_coordinator: {
    now: "admin_self",
    as: "update",
    is: does("update"),
  },
  admin_open: { now: "admin_self", as: "open", is: does("open") },
  admin_questions: {
    now: "admin_work",
    as: "questions, save, reopen or answer",
    is: does("questions", "save", "reopen", "answer"),
  },
  admin_usage: { now: "trace", as: "usage", is: does("usage") },
  admin_merge: {
    now: "admin_dev",
    as: "merge, schedule, scheduled or cancel",
    is: does("merge", "schedule", "scheduled", "cancel"),
  },
  admin_release: { now: "admin_dev", as: "release", is: does("release") },
  hooks: { now: "make", as: "kind hook", is: (args) => args.kind === "hook" },
  find_mcp_servers: { now: "make", as: "search", is: does("search") },
};

const renamed = (name: string) =>
  Object.hasOwn(RENAMED, name) ? RENAMED[name] : undefined;

/** The name of the tool that does what `name` did. */
export const nowNamed = (name: string): string => renamed(name)?.now ?? name;

/**
 * Switches as they count now. One that was off keeps the tool it is part of now off; one that was on switches nothing
 * else on, so nobody gets more than they had.
 */
export function currentSwitches(
  switches: Readonly<Record<string, boolean>>,
): Record<string, boolean> {
  const all = Object.entries(switches);
  const next = Object.fromEntries(all.filter(([name]) => !renamed(name)));
  for (const [name, on] of all) {
    const now = renamed(name)?.now;
    if (now !== undefined && !on) next[now] = false;
  }
  return next;
}

/** The old names a new switch for `change`'s tools takes the place of, so that what was off can be switched on. */
export const replacedBy = (change: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(
    Object.entries(RENAMED)
      .filter(([, { now }]) => Object.hasOwn(change, now))
      .map(([name]) => [name, null]),
  );

/** Whether a call is one of the tool `name`, also by the name it had before. */
export const isCallOf = (name: string, tool: string, args: unknown): boolean =>
  name === tool ||
  (renamed(name)?.now === tool &&
    renamed(name)?.is((args ?? {}) as Args) === true);

/** For instructions that name tools as they were called before: what those are called now. */
export function renamedNote(text: string): string | undefined {
  const old = Object.entries(RENAMED).filter(
    // "hooks" is a word like any other.
    ([name]) => name.includes("_") && new RegExp(`\\b${name}\\b`).test(text),
  );
  if (old.length === 0) return undefined;
  return `Some tools named above are now part of another one: ${old.map(([name, { now, as }]) => `${name} is ${now} (${as})`).join("; ")}.`;
}
