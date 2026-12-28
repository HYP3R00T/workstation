// What agents and studios may use of the computer (safety/fence/room.ts), for Athena. One project or studio she changes
// herself, within what all have together. The computer's own numbers and the switch are the person's, so that no agent
// lifts its own ceiling: those she proposes on a card. So is a change of what the person chose for one.
import { cpus, totalmem } from "node:os";
import {
  type LimitsInfo,
  memorySteps,
  type OwnLimit,
  threadSteps,
} from "@workstation/protocol";
import { given } from "../../../base/shared/given.ts";
import { room } from "../../../safety/fence/room.ts";
import type { Kind } from "../../../safety/fence/shares.ts";
import { askPerson, WAITING } from "../agree.ts";
import { studioTools } from "../studios/lent.ts";
import type { AdminOps } from "./ops.ts";
import { projectFor, type Where } from "./scope.ts";
import {
  refusal,
  type ToolApi,
  type ToolContext,
  type ToolResult,
} from "./tool.ts";

const MB = 1024 ** 2;

export type LimitArgs = {
  project?: string | undefined;
  studio?: string | undefined;
  on?: boolean | undefined;
  memory?: number | undefined;
  threads?: number | undefined;
};

const using = (used: number | undefined): string =>
  used === undefined ? "" : `, uses ${Math.round(used / MB)} MB now`;

const ownText = ({ memory, threads, by }: OwnLimit): string => {
  const parts = [
    ...(memory === undefined ? [] : [`${memory} MB`]),
    ...(threads === undefined ? [] : [`${threads} threads`]),
  ];
  return parts.length === 0
    ? "no limit of its own"
    : `${parts.join(" and ")}${by === "owner" ? ", chosen by the person" : ""}`;
};

/** What Core says of the limits, by name. */
export function listLimits({ workspace }: Where): string {
  const studios = studioTools.host?.list().studios ?? [];
  const info: LimitsInfo = room.info(
    workspace.projects.map(({ id }) => id),
    studios.map(({ id }) => id),
  );
  return [
    `Limits are ${info.on ? "on" : "off, so none of these counts now"}. This computer has ${Math.round(info.total / MB / 1024)} GB and ${info.cores} threads.`,
    `All agents and studios together: ${info.memory} MB and ${info.threads} threads${using(info.used)}. The app itself takes about 1 GB more, which the person's number includes.`,
    ...(info.on && !info.held
      ? ["Linux cannot end a program at its limit here: new work only waits."]
      : []),
    ...workspace.projects.map(
      ({ id, name }) =>
        `Project ${id} "${name}": ${ownText(info.projects[id] ?? {})}${using(info.projects[id]?.used)}`,
    ),
    ...studios.map(
      ({ id, name }) =>
        `Studio ${id} "${name}": ${ownText({ memory: info.studioMemory, threads: 2, ...info.studios[id] })}${using(info.studios[id]?.used)}`,
    ),
  ].join("\n");
}

function one(
  { project, studio }: LimitArgs,
  w: Where,
): { kind: Kind; id: string; name: string } {
  if (studio === undefined)
    return { kind: "project", ...projectFor(w, project) };
  const found = studioTools.host?.get(studio.trim());
  if (found === undefined) throw new Error("Studios are not running.");
  return { kind: "studio", ...found };
}

export async function changeLimit(
  args: LimitArgs,
  w: Where,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<string | ToolResult> {
  if (args.project !== undefined && args.studio !== undefined)
    throw new Error("Give a project or a studio, not both.");
  if (
    args.on === undefined &&
    args.memory === undefined &&
    args.threads === undefined
  )
    throw new Error("Give memory, threads or, for the computer, on.");
  if (args.project === undefined && args.studio === undefined)
    return changeWhole(args, ops, api, context);
  if (args.on !== undefined)
    throw new Error("The switch is the whole computer's.");
  const { kind, id, name } = one(args, w);
  const change = given({
    memory: args.memory === 0 ? null : args.memory,
    threads: args.threads === 0 ? null : args.threads,
  });
  room.check(change);
  const own = room.own(kind, id);
  if (own?.by === "owner") {
    const said = await askPerson(
      {
        title: `Change the limits of ${name}?`,
        message: `You chose ${ownText({ ...own, by: undefined })}. Asked for: ${changeText(args)}.`,
        kind: "confirm",
      },
      "Preferences",
      api,
      context,
    );
    if (said.kind === "wait") return WAITING;
    if (said.kind === "no") return refusal(said.why);
  }
  // What the person agreed to stays theirs.
  await room.change(kind, id, change, own?.by === "owner" ? "owner" : "agent");
  return `The ${kind} "${name}" has ${ownText({ ...room.own(kind, id), by: undefined })}.${room.on ? " It counts from now on." : " Limits are off, so it counts once the person turns them on."}`;
}

const changeText = ({ memory, threads }: LimitArgs): string =>
  [
    ...(memory === undefined
      ? []
      : [memory === 0 ? "the usual memory" : `${memory} MB`]),
    ...(threads === undefined
      ? []
      : [threads === 0 ? "the usual threads" : `${threads} threads`]),
  ].join(" and ");

/** The whole computer's: always the person's yes, whatever the Admin mode. */
async function changeWhole(
  { on, memory, threads }: LimitArgs,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<string | ToolResult> {
  const { setSetting } = ops;
  if (setSetting === undefined)
    throw new Error("Settings cannot be changed here.");
  const gigabytes = memory === undefined ? undefined : memory / 1024;
  const most = memorySteps(totalmem());
  if (gigabytes !== undefined && gigabytes !== 0 && !most.includes(gigabytes))
    throw new Error(
      `The whole computer's memory is one of ${most.map((gb) => gb * 1024).join(", ")} MB, or 0 for the recommended.`,
    );
  const steps = threadSteps(cpus().length);
  if (threads !== undefined && threads !== 0 && !steps.includes(threads))
    throw new Error(
      `The whole computer's threads are one of ${steps.join(", ")}, or 0 for the recommended.`,
    );
  const lines = [
    ...(on === undefined ? [] : [on ? "Turn limits on" : "Turn limits off"]),
    ...(gigabytes === undefined
      ? []
      : [
          gigabytes === 0
            ? "Memory: as recommended for this computer"
            : `Memory for Workstation in all: ${gigabytes} GB`,
        ]),
    ...(threads === undefined
      ? []
      : [
          threads === 0
            ? "Processor: as recommended for this computer"
            : `Processor for agents and studios: ${threads} of ${cpus().length} threads`,
        ]),
  ];
  const said = await askPerson(
    {
      title: "Change what Workstation may use of this computer?",
      message: lines.map((line) => `- ${line}`).join("\n"),
      kind: "confirm",
    },
    "Preferences, System",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  if (gigabytes !== undefined)
    await setSetting("limits.memory", String(gigabytes));
  if (threads !== undefined)
    await setSetting("limits.threads", String(threads));
  if (on !== undefined) await setSetting("limits.on", on);
  return `The person agreed. Done:\n${lines.join("\n")}`;
}
