// What agents run on, Claude Code or pi: the first thing on Models & providers, because it decides what the rest is.
import type { ClaudeCodeStatus } from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import { InfoTip, Segmented } from "@workstation/ui";
import { ModeIcon } from "@/features/agent/models/ModeIcon.tsx";
import { MODES, notReady, useMode } from "@/state/settings/mode.ts";

export function RunsOn({ status }: { status: ClaudeCodeStatus | undefined }) {
  const { mode, setMode } = useMode();
  const setting = settingDefinition("agents.runsOn");
  const problem = notReady("claude-code", status);
  if (setting === undefined) return null;
  return (
    <div className="flex flex-col items-start gap-2" data-setting={setting.key}>
      <div className="flex items-center gap-2 text-sm font-medium">
        {setting.title}
        <InfoTip label={`About ${setting.title}`}>
          {setting.description}
        </InfoTip>
      </div>
      <Segmented
        label={setting.title}
        value={mode}
        options={MODES.map(({ value, label }) => ({
          value,
          label,
          icon: <ModeIcon mode={value} />,
          disabled:
            value === "claude-code" &&
            value !== mode &&
            status?.installed === false,
        }))}
        onChange={setMode}
      />
      {problem === undefined ? null : (
        <p className="text-xs text-warning">
          {`Claude Code: ${problem.toLowerCase()}`}
        </p>
      )}
    </div>
  );
}
