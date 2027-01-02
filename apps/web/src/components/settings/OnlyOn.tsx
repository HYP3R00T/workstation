// Says that something does its work in conversations on one program alone. Without Claude Code there is only one, and
// nothing to say.
import type { RunsOn } from "@workstation/protocol";
import { Badge } from "@workstation/ui";
import { PROGRAM_NAMES, useClaudeHere } from "@/state/settings/programs.ts";

export function OnlyOn({ program }: { program: RunsOn | undefined }) {
  const claudeHere = useClaudeHere();
  return program === undefined || !claudeHere ? null : (
    <Badge variant="secondary">{PROGRAM_NAMES[program]} only</Badge>
  );
}
