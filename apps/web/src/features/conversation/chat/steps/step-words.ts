// A tool call in the owner's words: what it did, in one line, and which kind of work it was. The agent's own description
// comes first, where it gave one.
import type { Text } from "@workstation/protocol";
import { fieldOf } from "@/features/conversation/chat/workers/delegate-args.ts";
import { nameOf } from "@/lib/file-kinds.ts";

export type StepKind =
  | "thinking"
  | "command"
  | "file"
  | "web"
  | "helper"
  | "question"
  | "tool"
  | "message"
  | "error";

const KINDS: Record<string, StepKind> = {
  bash: "command",
  commands: "command",
  run_there: "command",
  read: "file",
  write: "file",
  edit: "file",
  web_fetch: "web",
  web_search: "web",
  browser: "web",
  agent: "helper",
  message_worker: "helper",
  admin_delegate: "helper",
  ask_human: "question",
  ask_to_change: "question",
};

export const kindOfStep = (name: string): StepKind => KINDS[name] ?? "tool";

const line = (text: string, most = 160): string => {
  const first = text.trim().split("\n")[0] ?? "";
  return first.length > most ? `${first.slice(0, most - 1)}…` : first;
};

/** `web_search` as "Web search". */
const plain = (name: string): string => {
  const words = name
    .replace(/^mcp__/, "")
    .replace(/_+/g, " ")
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What a call did. Its arguments may be cut short, so each is read from the text as far as it goes. */
export function wordsOf(name: string, args: Text | undefined): string {
  const get = (key: string) => {
    const value =
      args === undefined ? undefined : fieldOf(args.text, key)?.trim();
    return value === undefined || value === "" ? undefined : line(value);
  };
  const file = () => {
    const path = get("path");
    return path === undefined ? "a file" : nameOf(path);
  };
  switch (name) {
    case "bash":
      return get("description") ?? get("command") ?? "Run a command";
    case "run_there": {
      const where = get("computer");
      const what = get("description") ?? get("command") ?? "Run a command";
      return where === undefined ? what : `${what} on ${where}`;
    }
    case "read":
      return `Read ${file()}`;
    case "write":
      return `Write ${file()}`;
    case "edit":
      return `Change ${file()}`;
    case "show_artifact":
      return `Show ${get("title") ?? nameOf(get("file") ?? "an artifact")}`;
    case "web_fetch":
      return `Open ${get("url") ?? "a page"}`;
    case "web_search":
      return `Search the web for “${get("query") ?? "…"}”`;
    case "agent": {
      const action = get("action");
      if (action !== undefined && action !== "start")
        return action === "message"
          ? `Tell a helper: ${get("text") ?? "more"}`
          : action === "stop"
            ? "Stop a helper"
            : `Helpers: ${action}`;
      return `${get("agent") ?? "Helper"}: ${get("task") ?? "a task"}`;
    }
    case "admin_delegate":
      return `Hand over: ${get("title") ?? get("prompt") ?? "a task"}`;
    case "ask_human":
      return get("title") ?? get("question") ?? "A question for you";
    case "ask_to_change":
      return `May I change ${get("path") ?? "a file"}?`;
    case "claude_step":
      return `${plain(get("tool") ?? "A step of Claude Code")}${skillOf(get("skill"))}`;
  }
  const about = [
    "action",
    "description",
    "title",
    "name",
    "path",
    "query",
    "url",
    "text",
  ]
    .map(get)
    .find((value) => value !== undefined);
  return about === undefined ? plain(name) : `${plain(name)}: ${about}`;
}

const skillOf = (skill: string | undefined) =>
  skill === undefined ? "" : `: ${skill}`;

/** What the owner answered to a question, from what its call returned. */
export const answerIn = (output: string): string | undefined => {
  const said = /^The person answered: ([^\n]*)/.exec(output)?.[1];
  return said === undefined ? undefined : line(said, 80);
};
