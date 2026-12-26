// What an agent says a command is for. It is there for the owner, who reads it beside the chat: a hook that looks at a
// command must not match on it, and the shell has no use for it.
const ABOUT = "description";

/** A call's arguments without the words that are only for the owner. */
export function shownAlone<A extends Record<string, unknown>>(
  tool: string,
  args: A,
): A {
  if (tool !== "bash" || !(ABOUT in args)) return args;
  const { [ABOUT]: _, ...rest } = args;
  return rest as A;
}
