// Hooks: small files that act at a fixed moment of a conversation, such as before a tool runs. The owner's are in
// their Workstation folder, a project's in its .agents folder. The design is docs/designs/hooks.md.
import { z } from "zod";

/** What a hook may do at each moment, and the moment in a few words. */
export const HOOK_EVENTS = {
  "conversation-start": { label: "Conversation starts", may: ["add"] },
  "before-prompt": {
    label: "Before a message",
    may: ["add", "change", "stop", "ask"],
  },
  "before-tool": {
    label: "Before a tool",
    may: ["add", "change", "stop", "ask"],
  },
  "after-tool": { label: "After a tool", may: ["add", "change", "stop"] },
  "turn-end": { label: "Turn ends", may: ["add"] },
  "before-summary": { label: "Before a summary", may: ["stop"] },
  "helper-start": {
    label: "Helper starts",
    may: ["add", "change", "stop", "ask"],
  },
  "helper-finish": { label: "Helper finishes", may: ["add"] },
  "conversation-end": { label: "Conversation ends", may: [] },
} as const satisfies Record<
  string,
  { label: string; may: readonly HookEffect[] }
>;

export type HookEvent = keyof typeof HOOK_EVENTS;
export const HookEvent = z.enum(
  Object.keys(HOOK_EVENTS) as [HookEvent, ...HookEvent[]],
);

/** Add text, change the input, stop the step with a reason, or ask the person. */
export type HookEffect = "add" | "change" | "stop" | "ask";

export const HookRun = z.object({
  id: z.number().int(),
  at: z.number(),
  ms: z.number(),
  /** The hook's key. */
  hook: z.string(),
  event: HookEvent,
  conversationId: z.number().int().optional(),
  /** What it did; `none` when it let the step go on, `failed` when it broke and the step went on without it. */
  effect: z.enum(["none", "add", "change", "stop", "ask", "failed"]),
  /** What it added, its reason, or its error. */
  text: z.string().optional(),
  /** A try from Preferences or an agent's test, which touched nothing. */
  tried: z.boolean().optional(),
});
export type HookRun = z.infer<typeof HookRun>;

export const HookInfo = z.object({
  /** Where it is from and its name: `own/name`, or `project:3/name`. */
  key: z.string(),
  name: z.string(),
  description: z.string(),
  /** The project it came with; absent for the owner's own. */
  project: z.string().optional(),
  path: z.string(),
  /** The file as it is now, and its fingerprint with the files it names: a yes is to exactly this. */
  text: z.string(),
  hash: z.string(),
  event: HookEvent.optional(),
  /** When it runs, in words, such as "Before a tool: bash"; absent when the file does not say. */
  when: z.string().optional(),
  /** `changed`: it was on, and its file is not what was agreed to, so it does not run. */
  state: z.enum(["on", "off", "changed"]),
  /** Why the file cannot be used. */
  problem: z.string().optional(),
  /** The nearer hook of its name that runs in its place here. */
  replacedBy: z.string().optional(),
  /** With a project: whether it is on where nothing else is said. */
  everywhere: z.boolean().optional(),
  /** Newest first. */
  runs: z.array(HookRun),
});
export type HookInfo = z.infer<typeof HookInfo>;

/** `GET /api/hooks`, or `?project=<id>` for those of one project: the owner's, the studios' and its own. */
export const HookList = z.object({
  /** The folder the owner's own hooks are in. */
  folder: z.string(),
  hooks: z.array(HookInfo),
});
export type HookList = z.infer<typeof HookList>;

/**
 * `PUT /api/hooks/switch`: on is a yes to the file with this fingerprint. With `project` it counts there only, and null
 * follows the machine again.
 */
export const SwitchHook = z.object({
  key: z.string(),
  hash: z.string(),
  on: z.boolean().nullable(),
  project: z.string().optional(),
});
export type SwitchHook = z.infer<typeof SwitchHook>;

export const HookName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Use lowercase letters, digits and -.");

/** `PUT /api/hooks`: writes one of the owner's own hooks. */
export const SaveHook = z.object({
  name: HookName,
  text: z.string().max(100_000),
});
export type SaveHook = z.infer<typeof SaveHook>;

/** Something that happened before, to try a hook on. */
export const HookSample = z.object({
  id: z.string(),
  label: z.string(),
  input: z.record(z.string(), z.unknown()),
});
export type HookSample = z.infer<typeof HookSample>;

/** `POST /api/hooks/try`. */
export const TryHook = z.object({
  key: z.string(),
  input: z.record(z.string(), z.unknown()),
});
export type TryHook = z.infer<typeof TryHook>;
