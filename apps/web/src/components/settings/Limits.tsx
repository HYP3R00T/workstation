// What agents and studios may use of this computer: a switch and two sliders for all of them together (Preferences,
// System), and the same two for one project or studio, which end at what all have. The steps come from the computer's own
// memory and threads. The design note is docs/develop/limits.md.
import type { LimitsInfo, SetOwnLimit } from "@workstation/protocol";
import {
  memorySteps,
  ownMemorySteps,
  ownThreadSteps,
  STUDIO_THREADS,
  threadSteps,
  usualMemory,
  usualThreads,
} from "@workstation/protocol/limit-steps";
import {
  ErrorLine,
  Section,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { DeclaredRows, SliderSetting, StepSlider } from "./DeclaredRows.tsx";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
/** What the slider sends to go back to the usual. */
const USUAL = "0";

const size = (mb: number): string =>
  mb < 1024 ? `${mb} MB` : `${Number((mb / 1024).toFixed(1))} GB`;

const threadsText = (count: number): string =>
  count === 1 ? "1 thread" : `${count} threads`;

const stepsOf = (values: readonly number[], text: (value: number) => string) =>
  values.map((value) => ({ value: String(value), label: text(value) }));

/** The slider's own steps, with labels under the first and the last. */
const ends = (values: readonly number[]): string[] =>
  [values[0], values.at(-1)].map(String);

function Used({ info, used }: { info: LimitsInfo; used: number | undefined }) {
  if (used === undefined) return null;
  return (
    <p className="px-1 text-xs text-muted-foreground tabular-nums">
      {`In use now: ${size(Math.round(used / MB))}.`}
      {info.on && !info.held
        ? " Linux cannot end a program at its limit here: new work only waits."
        : ""}
    </p>
  );
}

export function WholeLimits() {
  const preferences = usePreferences();
  const { value: info } = useFetched<LimitsInfo>("/api/limits", 5000);
  if (info === undefined) return null;
  const { total, cores } = info;
  // As a computer is sold: the system keeps a little to itself.
  const whole = Math.ceil(total / GB / 2) * 2;
  const memory = (gb: number) =>
    `${gb} GB · ${Math.round((gb / whole) * 100)}%`;
  const threads = (count: number) => `${count} of ${cores} threads`;
  return (
    <Section
      title="Limits"
      info="Keep agents and studios from using too much of this computer. Projects and studios can have less of their own."
    >
      <SettingsGroup>
        <DeclaredRows keys={["limits.on"]} />
        {preferences.value("limits.on") === true ? (
          <>
            <SliderSetting
              settingKey="limits.memory"
              steps={stepsOf(memorySteps(total), (gb) => `${gb} GB`)}
              usual={{
                value: USUAL,
                label: memory(usualMemory(total)),
                at: String(usualMemory(total)),
              }}
              format={(step) => memory(Number(step.value))}
            />
            <SliderSetting
              settingKey="limits.threads"
              steps={stepsOf(threadSteps(cores), String)}
              usual={{
                value: USUAL,
                label: threads(usualThreads(cores)),
                at: String(usualThreads(cores)),
              }}
              format={(step) => threads(Number(step.value))}
            />
          </>
        ) : null}
      </SettingsGroup>
      <Used info={info} used={info.used} />
    </Section>
  );
}

/** One project's or studio's own. It says so where limits are off, as it then does nothing. */
export function OwnLimits({
  kind,
  id,
}: {
  kind: "project" | "studio";
  id: string;
}) {
  const [problem, setProblem] = useState<string>();
  const { value: info, reload } = useFetched<LimitsInfo>("/api/limits", 5000);
  if (info === undefined) return null;
  const own = info[`${kind}s`][id] ?? {};
  const set = async (change: SetOwnLimit) => {
    setProblem(await call("PUT", `/api/limits/${kind}/${id}`, change));
    reload();
  };
  const project = kind === "project";
  const memory = ownMemorySteps(info.memory);
  const threads = ownThreadSteps(info.threads);
  const usual = {
    memory: Math.min(project ? info.memory : info.studioMemory, info.memory),
    threads: Math.min(project ? info.threads : STUDIO_THREADS, info.threads),
  };
  // The computer's may have been lowered since.
  const now = (value: number | undefined, most: number) =>
    value === undefined ? USUAL : String(Math.min(value, most));
  const near = (steps: number[], value: number) =>
    String(steps.find((step) => step >= value) ?? steps.at(-1));
  const rows = (
    <>
      <ErrorLine>{problem}</ErrorLine>
      {info.on ? (
        <SettingsGroup>
          <SettingsRow label="Memory" wide>
            <StepSlider
              label="Memory"
              steps={stepsOf(memory, size)}
              ticks={ends(memory)}
              value={now(own.memory, info.memory)}
              usual={{
                value: USUAL,
                label: project ? "No limit of its own" : size(usual.memory),
                at: near(memory, usual.memory),
              }}
              onChange={(next) =>
                void set({ memory: next === USUAL ? null : Number(next) })
              }
            />
          </SettingsRow>
          <SettingsRow label="Processor" wide>
            <StepSlider
              label="Processor"
              steps={stepsOf(threads, threadsText)}
              ticks={ends(threads)}
              value={now(own.threads, info.threads)}
              usual={{
                value: USUAL,
                label: project
                  ? "No limit of its own"
                  : threadsText(usual.threads),
                at: near(threads, usual.threads),
              }}
              onChange={(next) =>
                void set({ threads: next === USUAL ? null : Number(next) })
              }
            />
          </SettingsRow>
        </SettingsGroup>
      ) : (
        <p className="px-1 text-sm text-muted-foreground">
          Limits are off. Turn them on in Preferences, System.
        </p>
      )}
      <Used info={info} used={own.used} />
    </>
  );
  // A studio's are in a dialog, which says what they are.
  return project ? (
    <Section
      title="Limits"
      info="What this project's agents, their commands and its studio may use together, at most what all agents and studios may."
    >
      {rows}
    </Section>
  ) : (
    <div className="flex flex-col gap-2">{rows}</div>
  );
}
