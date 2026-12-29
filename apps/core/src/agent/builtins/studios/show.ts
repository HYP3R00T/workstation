// Studios in words, as agents and the owner's cards read them.
import {
  STUDIO_PARTS,
  type StudioInfo,
  type StudioProblem,
  type StudioSave,
} from "@workstation/protocol";
import type { ToolExecutionResult } from "../../../models/engine/durable.ts";
import { studioTools } from "../lent.ts";

export const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
export const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

const stateOf = (studio: StudioInfo) =>
  !studio.enabled ? "off" : studio.running ? "running" : "on";

/** A studio with all an agent may want to know of it. */
export const show = (studio: StudioInfo): string => {
  const { tools = [], where = [] } =
    studioTools.host?.offeredIn(studio.id) ?? {};
  return [
    `${studio.id}  "${studio.name}"  ${stateOf(studio)}  ${studio.folder}`,
    ...(studio.from === undefined ? [] : [`  Installed from ${studio.from}`]),
    ...(studio.description === "" ? [] : [`  ${studio.description}`]),
    ...(studio.parts.length === 0
      ? []
      : [
          `  Brings: ${studio.parts.map((part) => STUDIO_PARTS[part].toLowerCase()).join(", ")}`,
        ]),
    ...(tools.length === 0
      ? []
      : [
          `  Tools: ${tools.join(", ")}, on in ${["its own project", ...where].join(", ")}${where.length > 0 ? "" : `. To use one from elsewhere, hand the work to the project ${studio.name} (Athena: admin_delegate, project "${studio.name}"); to have them there for good, "offer" asks the person`}`,
        ]),
    ...(studio.settings ?? []).map(
      ({ key, label, type, value }) =>
        `  Setting ${key} (${label}, ${type}): ${type === "secret" ? (value === true ? "given" : "not given") : JSON.stringify(value ?? null)}`,
    ),
    ...(studio.asks === undefined
      ? []
      : [
          `  Asks for: ${studio.asks.words.join("; ")}${studio.asks.agreed ? "" : ` (not agreed to yet: "on" asks the person)`}`,
        ]),
    ...(studio.move === undefined
      ? []
      : [
          `  Its project still works in ${studio.move.from.join(", ")}. The person can move it to ${studio.move.to} in Preferences, Studios & widgets`,
        ]),
    ...(studio.offers ?? []).map(
      ({ name, description, change }) =>
        `  Offers other studios ${name}${change === true ? ", which changes it" : ""}: ${description}`,
    ),
    ...(studio.jobs ?? []).map(
      ({ id, label, state, progress, text }) =>
        `  Job ${id} (${label}): ${state}${progress === undefined ? "" : ` ${Math.round(progress * 100)}%`}${text === undefined ? "" : `, ${text}`}`,
    ),
    ...(studio.error === undefined ? [] : [`  Error: ${studio.error}`]),
    ...(studio.missing === undefined
      ? []
      : [`  Needs programs not installed here: ${studio.missing.join(", ")}`]),
  ].join("\n");
};

export const showProblem = (problem: StudioProblem): string =>
  [
    `${new Date(problem.at).toISOString()}  ${problem.kind}${problem.times === 1 ? "" : `, ${problem.times} times`}: ${problem.message}`,
    ...(problem.stack === undefined ? [] : [problem.stack]),
  ].join("\n");

export const showSave = ({
  id,
  at,
  version,
  worked,
  files,
  more,
  now,
}: StudioSave) =>
  `${id}  ${new Date(at).toISOString()}  ${version}  ${worked ? "worked" : "before going back"}${now === true ? "  as it is now" : ""}${files.length === 0 ? "" : `  changed: ${files.join(", ")}${more === 0 ? "" : ` and ${more} more`}`}`;

/** What the person says yes to when a studio is switched on. */
export const asksText = ({
  asks,
  folder,
}: {
  asks?: StudioInfo["asks"] | undefined;
  folder: string;
}): string =>
  [
    ...(asks?.words ?? ["It uses only its own code and data."]).map((words) =>
      asks === undefined ? words : `- ${words}`,
    ),
    "",
    `It is in ${folder}.`,
  ].join("\n");
