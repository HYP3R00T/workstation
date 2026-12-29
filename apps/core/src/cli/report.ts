// `workstation report`: the text of Preferences, System, Report a problem, also while Core is stopped.
import type { ProblemReport } from "@workstation/protocol";
import type { Home } from "../base/storage/home.ts";
import { channelOf, localSetting } from "../install/lifecycle/releases.ts";
import { aboutInfo } from "../install/running/about.ts";
import { problemReport } from "../install/running/report.ts";
import { ClaudeProgram } from "../models/claude-code/program.ts";
import { tryFence } from "../safety/fence/try.ts";

export async function report(home: Home): Promise<ProblemReport> {
  const claude =
    localSetting(home, "agents.runsOn") === "claude-code"
      ? new ClaudeProgram(() =>
          String(localSetting(home, "claudeCode.command") ?? ""),
        )
      : undefined;
  const [{ unfenced: _, ...about }, fence, known] = await Promise.all([
    aboutInfo(),
    tryFence(),
    claude?.known(),
  ]);
  return problemReport({
    logs: home.logs,
    about: { ...about, ...(fence.on ? {} : { unfenced: fence.help }) },
    channel: channelOf(home),
    claude: claude && (known?.version ?? "not found"),
  });
}
