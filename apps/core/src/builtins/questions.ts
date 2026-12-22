// The question a built-in tool's parked call puts to the owner, by the tool.
import type { AskQuestion } from "@workstation/protocol";
import { adminQuestion } from "./admin/admin-mode.ts";
import { studioQuestion } from "./studios/tool.ts";

export function builtinQuestion(
  tool: string,
  args: unknown,
): AskQuestion | undefined {
  return adminQuestion(tool, args) ?? studioQuestion(tool, args);
}
