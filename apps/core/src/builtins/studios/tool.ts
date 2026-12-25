// The `studios` tool: an agent makes a studio from the template, switches studios on and off, reloads them and reads
// their errors; `studio_screen` (screen.ts) looks at one. Switching on one the agent did not make in this conversation, or one that asks for something,
// waits for the owner's yes. The design note is docs/designs/studios.md.
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  STUDIO_PARTS,
  type StudioInfo,
  type StudioProblem,
  type StudioSave,
} from "@workstation/protocol";
import type { Context } from "../../engine/chord-context.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { bool, int, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { given } from "../../shared/given.ts";
import type { StudioHost } from "../../studios/host.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { askPerson, WAITING } from "../agree.ts";
import { type AddOnAnswer, installAddOn, removeAddOn } from "./add-on.ts";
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

const answerOf = (answer: AddOnAnswer) =>
  "kind" in answer
    ? answer
    : "refused" in answer
      ? refusal(answer.refused)
      : text("done" in answer ? show(answer.done) : answer.said);

const stateOf = (studio: StudioInfo) =>
  !studio.enabled ? "off" : studio.running ? "running" : "on";

const show = (studio: StudioInfo): string => {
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
          `  Tools: ${tools.join(", ")}, on in ${["its own project", ...where].join(", ")}`,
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
          `  Its project still works in ${studio.move.from.join(", ")}. The person can move it to ${studio.move.to} in Preferences, Studios`,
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

const showProblem = (problem: StudioProblem): string =>
  [
    `${new Date(problem.at).toISOString()}  ${problem.kind}${problem.times === 1 ? "" : `, ${problem.times} times`}: ${problem.message}`,
    ...(problem.stack === undefined ? [] : [problem.stack]),
  ].join("\n");

const showSave = ({ id, at, version, worked, files, more, now }: StudioSave) =>
  `${id}  ${new Date(at).toISOString()}  ${version}  ${worked ? "worked" : "before going back"}${now === true ? "  as it is now" : ""}${files.length === 0 ? "" : `  changed: ${files.join(", ")}${more === 0 ? "" : ` and ${more} more`}`}`;

/** What the person says yes to when a studio is switched on. */
const asksText = ({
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

/** Switches a studio. On asks the person first, unless the agent made it in this conversation and it asks for nothing. */
export async function switchStudio(
  id: string,
  on: boolean,
  api: ToolExecutionApi,
  context: Context,
) {
  const { host } = studioTools;
  if (host === undefined) return refusal("Studios are not running.");
  const studio = host.get(id);
  const waits = studio.asks?.agreed === false;
  const others = host.madeIn(id) !== Number(api.conversationId);
  const message = asksText(studio);
  if (on && (waits || (!studio.enabled && others))) {
    const said = await askPerson(
      {
        title:
          studio.enabled && waits
            ? `Let ${studio.name} do this?`
            : `Switch on ${studio.name}?`,
        message,
        kind: "confirm",
      },
      "Studios",
      api,
      context,
    );
    if (said.kind === "wait") return WAITING;
    if (said.kind === "no") return refusal(said.why);
    if (said.question.message !== asksText(host.get(id)))
      return refusal("What it asks for changed meanwhile. Ask again.");
  }
  return text(
    show(
      await host.setEnabled(
        id,
        on,
        on ? given({ agreed: studio.asks?.mark }) : {},
      ),
    ),
  );
}

/** Where the agent says a studio is or goes, outside the owner's studio folder. */
const placeOf = (path: string): string => {
  const full = path.trim().replace(/^~(?=\/)/, homedir());
  if (!isAbsolute(full)) throw new Error("Give the folder's full path.");
  return resolve(full);
};

/** Takes in a studio kept elsewhere, or makes one there, once the person agrees. */
async function elsewhere(
  folder: string,
  make: { name: string; description: string } | undefined,
  api: ToolExecutionApi,
  context: Context,
) {
  const { host } = studioTools;
  if (host === undefined) return refusal("Studios are not running.");
  const there = make === undefined ? await host.folders.at(folder) : undefined;
  const { name } = make ?? there ?? { name: "" };
  const said = await askPerson(
    {
      title:
        make === undefined ? `Add the studio ${name}?` : `Make ${name} there?`,
      message:
        make === undefined
          ? asksText({ ...there, folder })
          : `In ${folder}, outside your studio folder.`,
      kind: "confirm",
    },
    "Studios",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  if (
    there !== undefined &&
    said.question.message !== asksText({ ...there, folder })
  )
    return refusal("What it asks for changed meanwhile. Ask again.");
  const studio =
    make === undefined
      ? await host.folders.add(folder, there?.asks?.mark)
      : await host.create({
          ...make,
          folder,
          conversationId: Number(api.conversationId),
        });
  return text(show(studio));
}

/** Switches a studio's tools on in more places than its own project, which asks the person, or off again. */
async function offerStudio(
  id: string,
  to: string,
  on: boolean,
  api: ToolExecutionApi,
  context: Context,
) {
  const { host } = studioTools;
  if (host === undefined) return refusal("Studios are not running.");
  if (on) {
    const { name } = host.get(id);
    const { tools } = host.offeredIn(id);
    const said = await askPerson(
      {
        title: `Switch on the tools of ${name} ${host.offerPlace(to)}?`,
        message: tools.join(", "),
        kind: "confirm",
      },
      "Studios",
      api,
      context,
    );
    if (said.kind === "wait") return WAITING;
    if (said.kind === "no") return refusal(said.why);
  }
  await host.offer(id, to, on);
  return text(show(host.get(id)));
}

const studiosTool = defineTool({
  name: NAME,
  deferred: true,
  description:
    'Studios are small apps inside Workstation, each a folder of code with screens for the person and tools for agents. When someone wants a place to do a kind of work (edit videos, track reading, sort photos), make one. action "list": every studio, its state, folder, error, and the programs it needs that are not installed. "create": a new working studio from the template, switched on; give its name and a one-line description, then edit its files, which load as you save; a folder too when it belongs elsewhere, such as a repository of its own, which asks the person. "add": run a studio that is kept in another folder, from there, which asks the person; "forget" takes it off the list and leaves its folder. "install": an add-on someone shared, from its link (a git repository, or a folder in one); the person sees what it holds and asks for before anything of it is here. "update": look for a newer version of one that came from a link, and show the person what changes; "remove" takes such a one off. "on" and "off" switch one; "on" asks the person first for a studio you did not make in this conversation, or when its studio.json asks for something new (folders, network, programs, other studios, sound, microphone, asksAgents), without which it uses only its own code and data. "reload": load it again now. "errors": its newest errors, with their place in its code. Errors its screens make in the browser are not among them: see studio_screen. "set": change one of its settings, but not a secret, which the person gives in Preferences, Studios. "show": open one of its screens for the person, or move it to another place with params, while they watch. "stop": stop one of its background jobs, by its number from list. "undo": take back the last change made to its data, by whoever made it. "saves": the save points of its code, one for each time it loaded without an error; "back": put the code back as it was at one, which can be taken back the same way. Its data stays. "check": before its code goes to others, the files that would go, and the keys, private places and missing packages in them. "offer": its tools are on in its own project only; switch them on elsewhere too, which asks the person, or off again.',
  parameters: obj({
    action: oneOf([
      "list",
      "create",
      "add",
      "forget",
      "install",
      "update",
      "remove",
      "on",
      "off",
      "reload",
      "errors",
      "set",
      "offer",
      "show",
      "stop",
      "undo",
      "saves",
      "back",
      "check",
    ]),
    id: opt(
      str({ description: "All but list, create, add and install: its id." }),
    ),
    link: opt(str({ description: "install: the https link." })),
    folder: opt(
      str({
        description:
          "add: the studio's folder. create: the new folder, only when it goes elsewhere than the person's studio folder. A full path.",
      }),
    ),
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
    job: opt(int({ description: "stop: the job's number." })),
    save: opt(int({ description: "back: the save point's number." })),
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
        const { studios, unreadable, removed, home } = host.list();
        return text(
          [
            studios.map(show).join("\n") || "No studios yet.",
            ...unreadable.map(({ folder, error }) => `${folder}: ${error}`),
            ...removed.map(
              ({ id, folder }) =>
                `${id}  removed by the person, who can put it back in Preferences, Studios  ${folder}`,
            ),
            `New ones are made in ${home}. What a studio may use is typed in ${API_TYPES}.`,
          ].join("\n"),
        );
      }
      if (args.action === "create") {
        const name = args.name?.trim() ?? "";
        if (name === "") return refusal("Give the studio's name.");
        const description = args.description?.trim() ?? "";
        if (args.folder !== undefined)
          return await elsewhere(
            placeOf(args.folder),
            { name, description },
            api,
            context,
          );
        const made = await host.create({
          name,
          description,
          conversationId: Number(api.conversationId),
        });
        return text(
          `Made and switched on.\n${show(made)}\nIt now holds the template: read its AGENTS.md first, then change it. What a studio may use is typed in ${API_TYPES}. The person opens it under Studios. Its own tools are on in the conversations of its project, "${made.name}"; "offer" switches them on elsewhere.`,
        );
      }
      if (args.action === "add")
        return await elsewhere(
          placeOf(args.folder ?? ""),
          undefined,
          api,
          context,
        );
      if (args.action === "install")
        return answerOf(
          await installAddOn(
            host.addOns,
            { link: args.link ?? "" },
            api,
            context,
          ),
        );
      const id = args.id?.trim() ?? "";
      if (id === "") return refusal("Give the studio's id from list.");
      switch (args.action) {
        case "on":
        case "off":
          return await switchStudio(id, args.action === "on", api, context);
        case "update":
          return answerOf(
            await installAddOn(host.addOns, { id }, api, context),
          );
        case "remove":
          return answerOf(
            await removeAddOn(host.addOns, host.get(id), api, context),
          );
        case "forget":
          await host.folders.forget(id);
          return text("Forgotten. Its folder and its data stay.");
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
              "A secret is for the person to give: ask_secret asks them on a card.",
            );
          return text(
            show(await host.set(id, { [setting]: JSON.parse(value) })),
          );
        }
        case "offer":
          return await offerStudio(
            id,
            args.to ?? "everywhere",
            args.offered !== false,
            api,
            context,
          );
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
        case "stop":
          await host.stopJob(id, args.job ?? 0);
          return text(show(host.get(id)));
        case "undo": {
          const { text: said, isError } = await host.undo(id, {});
          return isError === true ? refusal(said) : text(said);
        }
        case "saves":
          return text(
            (await host.saves(id)).map(showSave).join("\n") ||
              "No save points yet.",
          );
        case "back": {
          const left = await host.back(id, args.save ?? 0);
          return text(
            [
              show(host.get(id)),
              ...(left.length === 0
                ? []
                : [`These did not go back: ${left.join(", ")}`]),
            ].join("\n"),
          );
        }
        case "check": {
          const { look } = await host.share(id);
          return text(
            [
              `${look.files.length} files: ${look.files.map(({ path }) => path).join(", ")}`,
              ...look.notes.map(
                ({ words, places, more }) =>
                  `- ${words}${places.length === 0 ? "" : `: ${places.join(", ")}`}${more === 0 ? "" : ` and ${more} more`}`,
              ),
              "Nothing was sent. Publishing it needs the person's yes to where it goes and who can see it.",
            ].join("\n"),
          );
        }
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
