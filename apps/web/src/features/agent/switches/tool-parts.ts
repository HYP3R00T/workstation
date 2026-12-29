// How a page of tools is parted: on Claude Code its own first, then what Workstation adds, which starts folded; on pi all
// are one list.

/** What Claude Code has itself, which the same switches count for (models/claude-code/session/reach.ts in Core). */
const ITS_OWN: readonly string[] = ["files", "commands", "agents", "web"];

type Part = {
  id: string;
  title: string;
  info: string;
  has: (group: string) => boolean;
  startOpen: boolean;
};
const ALL: Part = {
  id: "tools-list",
  title: "Tools",
  info: "Each is on or off for the whole computer until a project or conversation sets its own. Open a tool to see what it does.",
  has: () => true,
  startOpen: true,
};
const ON_CLAUDE_CODE: readonly Part[] = [
  {
    id: "tools-claude-code",
    title: "Claude Code",
    info: "Its own tools. A switch here counts for them too.",
    has: (group) => ITS_OWN.includes(group),
    startOpen: true,
  },
  {
    id: "tools-workstation",
    title: "Workstation",
    info: "What Workstation adds: Claude Code gets these in your conversations here.",
    has: (group) => !ITS_OWN.includes(group),
    startOpen: false,
  },
];

export const toolParts = (onClaudeCode: boolean): readonly Part[] =>
  onClaudeCode ? ON_CLAUDE_CODE : [ALL];
