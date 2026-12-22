// The `studios` tool: an agent makes a studio from the template, switches studios on and off, reloads them and reads
// their errors; `studio_screen` (screen.ts) looks at one. A studio's code runs as the owner, so switching on one the agent did not make in this conversation
// waits for the owner's yes. The design note is docs/designs/studios.md.
import { fileURLToPath } from "node:url";
import {
  type AskQuestion,
  STUDIO_PARTS,
  type StudioInfo,
  type StudioProblem,
} from "@workstation/protocol";
import type { Context } from "../../engine/chord-context.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import type { StudioHost } from "../../studios/host.ts";
import { ASK_TOOL, AskSignal } from "../../tools/ask.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import type { Visit } from "./look.ts";
import { SCREEN_TOOL, screenTool } from "./screen.ts";

/** What Core lends the tools. Set while Core runs. */
export const studioTools: {
  host: StudioHost | undefined;
  /** Signs in to the web app for a look at a screen; undefined where Core has no web app to show. */
  visit: (() => Promise<Visit>) | undefined;
} = { host: undefined, visit: undefined };

const NAME = "studios";
const API_TYPES = fileURLToPath(import.meta.resolve("@workstation/studio-api"));

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

const stateOf = (studio: StudioInfo) =>
  !studio.enabled ? "off" : studio.running ? "running" : "on";

const show = (studio: StudioInfo): string => {
  const { tools = [], where = [] } =
    studioTools.host?.offeredIn(studio.id) ?? {};
  return [
    `${studio.id}  "${studio.name}"  ${stateOf(studio)}  ${studio.folder}`,
    ...(studio.description === "" ? [] : [`  ${studio.description}`]),
    ...(studio.parts.length === 0
      ? []
      : [
          `  Brings: ${studio.parts.map((part) => STUDIO_PARTS[part].toLowerCase()).join(", ")}`,
        ]),
    ...(tools.length === 0
      ? []
      : [
          `  Tools: ${tools.join(", ")}, on in ${["its own project", ...where].join(", ")}`,
        ]),
    ...(studio.settings ?? []).map(
      ({ key, label, type, value }) =>
        `  Setting ${key} (${label}, ${type}): ${type === "secret" ? (value === true ? "given" : "not given") : JSON.stringify(value ?? null)}`,
    ),
    ...(studio.error === undefined ? [] : [`  Error: ${studio.error}`]),
    ...(studio.missing === undefined
      ? []
      : [`  Needs programs not installed here: ${studio.missing.join(", ")}`]),
  ].join("\n");
};

const showProblem = (problem: StudioProblem): string =>
  [
    `${new Date(problem.at).toISOString()}  ${problem.kind}${problem.times === 1 ? "" : `, ${problem.times} times`}: ${problem.message}`,
    ...(problem.stack === undefined ? [] : [problem.stack]),
  ].join("\n");

/** Core's question while a call to switch a studio on waits for the owner. */
export function studioQuestion(
  tool: string,
  args: unknown,
): AskQuestion | undefined {
  if (tool !== NAME) return undefined;
  const { id } = (args ?? {}) as { id?: string };
  const studio = studioTools.host
    ?.list()
    .studios.find((item) => item.id === id);
  return {
    title: `Switch on ${studio?.name ?? id ?? "the studio"}?`,
    message: `Its code can read and change your files, and use the network.${studio === undefined ? "" : ` It is in ${studio.folder}.`}`,
    kind: "confirm",
  };
}

/** Whether the studio may be switched on: "yes", "wait" for the owner's answer, or why not. */
async function mayStart(
  host: StudioHost,
  id: string,
  api: ToolExecutionApi,
  context: Context,
): Promise<"yes" | "wait" | { why: string }> {
  if (host.get(id).enabled || host.madeIn(id) === Number(api.conversationId))
    return "yes";
  const { tools } = await api.agent(context);
  if (!tools.some((tool) => tool.name === ASK_TOOL))
    return {
      why: "Switching on a studio you did not make here needs the person's yes, and you cannot ask them. Say so in your answer.",
    };
  const state = await api.readSignal(AskSignal, "answer", context);
  if (state === undefined) return "wait";
  return state.kind === "value" &&
    state.value.outcome === "answered" &&
    state.value.value === true
    ? "yes"
    : {
        why: "The person did not agree to switch it on. Do not ask again unless they tell you to.",
      };
}

const studiosTool = defineTool({
  name: NAME,
  description:
    'Studios are small apps inside Workstation, each a folder of code with screens for the person and tools for agents. When someone wants a place to do a kind of work (edit videos, track reading, sort photos), make one. action "list": every studio, its state, folder, error, and the programs it needs that are not installed. "create": a new working studio from the template, switched on; give its name and a one-line description, then edit its files, which load as you save. "on" and "off" switch one; "on" for a studio you did not make in this conversation asks the person first. "reload": load it again now. "errors": its newest errors, with their place in its code. Errors its screens make in the browser are not among them: see studio_screen. "set": change one of its settings, but not a secret, which the person gives in Preferences, Studios. "show": open one of its screens for the person, or move it to another place with params, while they watch. "undo": take back the last change made to its data, by whoever made it. "offer": its tools are on in its own project only; switch them on elsewhere too, or off again.',
  parameters: obj({
    action: oneOf([
      "list",
      "create",
      "on",
      "off",
      "reload",
      "errors",
      "set",
      "offer",
      "show",
      "undo",
    ]),
    id: opt(str({ description: "All but list and create: its id." })),
    setting: opt(str({ description: "set: its key from list." })),
    value: opt(
      str({ description: "set: the new value as JSON; null for the default." }),
    ),
    screen: opt(str({ description: "show: the screen's id in its web part." })),
    params: opt(
      str({
        description:
          'show: what the screen is opened with, as a JSON object of texts, such as {"card":"12"}.',
      }),
    ),
    to: opt(str({ description: 'offer: "everywhere", or a project.' })),
    offered: opt(bool({ description: "offer: false takes them away again." })),
    name: opt(
      str({
        description:
          "create: what the person calls it, such as Video editor. Its id comes from this.",
        maxLength: 80,
      }),
    ),
    description: opt(
      str({ description: "create: what it is for.", maxLength: 400 }),
    ),
  }),
  replay: "unsafe",
  execute: async (args, api, context) => {
    const { host } = studioTools;
    if (host === undefined) return refusal("Studios are not running.");
    try {
      if (args.action === "list") {
        const { studios, unreadable, home } = host.list();
        return text(
          [
            studios.map(show).join("\n") || "No studios yet.",
            ...unreadable.map(({ folder, error }) => `${folder}: ${error}`),
            `New ones are made in ${home}. What a studio may use is typed in ${API_TYPES}.`,
          ].join("\n"),
        );
      }
      if (args.action === "create") {
        const name = args.name?.trim() ?? "";
        if (name === "") return refusal("Give the studio's name.");
        const made = await host.create({
          name,
          description: args.description?.trim() ?? "",
          conversationId: Number(api.conversationId),
        });
        return text(
          `Made and switched on.\n${show(made)}\nIt now holds the template: read its AGENTS.md first, then change it. What a studio may use is typed in ${API_TYPES}. The person opens it under Studios. Its own tools are on in the conversations of its project, "${made.name}"; "offer" switches them on elsewhere.`,
        );
      }
      const id = args.id?.trim() ?? "";
      if (id === "") return refusal("Give the studio's id from list.");
      switch (args.action) {
        case "on": {
          const may = await mayStart(host, id, api, context);
          if (may === "wait")
            return { kind: "sleep", signals: [AskSignal.key("answer")] };
          if (may !== "yes") return refusal(may.why);
          return text(show(await host.setEnabled(id, true)));
        }
        case "set": {
          const { setting = "", value = "null" } = args;
          if (
            host
              .get(id)
              .settings?.some(
                ({ key, type }) => key === setting && type === "secret",
              )
          )
            return refusal(
              "A secret is for the person to give, in Preferences, Studios. Never ask for it here.",
            );
          return text(
            show(await host.set(id, { [setting]: JSON.parse(value) })),
          );
        }
        case "offer":
          await host.offer(id, args.to ?? "everywhere", args.offered !== false);
          return text(show(host.get(id)));
        case "show":
          host.show(id, {
            screen: args.screen ?? "",
            params: Object.fromEntries(
              Object.entries(JSON.parse(args.params ?? "{}")).map(
                ([key, value]) => [key, String(value)],
              ),
            ),
            conversationId: Number(api.conversationId),
          });
          return text(
            "Shown to the person, if they have this conversation or the studio open.",
          );
        case "undo": {
          const { text: said, isError } = await host.undo(id, {});
          return isError === true ? refusal(said) : text(said);
        }
        case "off":
          return text(show(await host.setEnabled(id, false)));
        case "reload":
          return text(show(await host.reload(id)));
        case "errors":
          return text(
            [
              show(host.get(id)),
              ...host.problems(id).map(showProblem),
              ...(host.problems(id).length === 0
                ? ["No errors since Workstation started."]
                : []),
            ].join("\n\n"),
          );
      }
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

/** Studios, on by default: an agent asked for a place to do some work can make one. */
export function studiosGroup(): ToolGroupEntry {
  const registrations = [studiosTool, screenTool(studioTools)];
  return {
    id: "studios",
    name: "Studios",
    description:
      "Make a studio, a small app inside Workstation, and look after the ones there are.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: NAME,
        label: "Studios",
        description:
          "List, create, reload and switch studios, and read their errors.",
        enabledByDefault: true,
        card: {
          use: "The person wants a place to do some work again and again.",
          avoid: "A one-time result: a file or an answer does.",
          with: ["studio_screen", "build-studio"],
        },
      },
      {
        name: SCREEN_TOOL,
        label: "Look at a studio",
        description:
          "Open a studio's screen in a browser of its own, try it, and get a picture and its errors.",
        enabledByDefault: true,
        card: {
          use: "Checking a studio's screen after a change.",
          avoid: "Pages on the web.",
          with: ["studios"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-studios",
      tools: registrations,
    }),
    registrations,
  };
}
