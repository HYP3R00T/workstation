// What the `studios` tool does for each of its actions.
import { fileURLToPath } from "node:url";
import type { StudioHost } from "../../../apps/studios/host.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import type {
  ToolExecutionApi,
  ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import type { WAITING } from "../agree.ts";
import { type AddOnAnswer, installAddOn, removeAddOn } from "./add-on.ts";
import { elsewhere, offerStudio, placeOf, switchStudio } from "./asking.ts";
import { refusal, show, showProblem, showSave, text } from "./show.ts";

const API_TYPES = fileURLToPath(import.meta.resolve("@workstation/studio-api"));

/** What the agent gave besides the action. */
export type StudioArgs = {
  id?: string;
  link?: string;
  folder?: string;
  setting?: string;
  value?: string;
  screen?: string;
  params?: string;
  job?: number;
  save?: number;
  to?: string;
  offered?: boolean;
  name?: string;
  description?: string;
};

type Call = {
  host: StudioHost;
  args: StudioArgs;
  api: ToolExecutionApi;
  context: Context;
};
type Said = ToolExecutionResult<never> | typeof WAITING;
type Action = (call: Call) => Promise<Said> | Said;
/** One that is about a studio there is. */
type OneAction = (id: string, call: Call) => Promise<Said> | Said;

const answerOf = (answer: AddOnAnswer) =>
  "kind" in answer
    ? answer
    : "refused" in answer
      ? refusal(answer.refused)
      : text("done" in answer ? show(answer.done) : answer.said);

const ANY = {
  list: ({ host }) => {
    const { studios, unreadable, home } = host.list();
    return text(
      [
        studios.map(show).join("\n") || "No studios yet.",
        ...unreadable.map(({ folder, error }) => `${folder}: ${error}`),
        `New ones are made in ${home}. What a studio may use is typed in ${API_TYPES}.`,
      ].join("\n"),
    );
  },
  create: async ({ host, args, api, context }) => {
    const name = args.name?.trim() ?? "";
    if (name === "") return refusal("Give the studio's name.");
    const description = args.description?.trim() ?? "";
    if (args.folder !== undefined)
      return elsewhere(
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
  },
  add: ({ args, api, context }) =>
    elsewhere(placeOf(args.folder ?? ""), undefined, api, context),
  install: async ({ host, args, api, context }) =>
    answerOf(
      await installAddOn(host.addOns, { link: args.link ?? "" }, api, context),
    ),
} satisfies Record<string, Action>;

const ONE = {
  on: (id, { api, context }) => switchStudio(id, true, api, context),
  off: (id, { api, context }) => switchStudio(id, false, api, context),
  update: async (id, { host, api, context }) =>
    answerOf(await installAddOn(host.addOns, { id }, api, context)),
  remove: async (id, { host, api, context }) =>
    answerOf(await removeAddOn(host.addOns, host.get(id), api, context)),
  forget: async (id, { host }) => {
    await host.folders.forget(id);
    return text("Forgotten. Its folder and its data stay.");
  },
  set: async (id, { host, args: { setting = "", value = "null" } }) => {
    const isSecret = host
      .get(id)
      .settings?.some(({ key, type }) => key === setting && type === "secret");
    if (isSecret)
      return refusal(
        "A secret is for the person to give: ask_secret asks them on a card.",
      );
    return text(show(await host.set(id, { [setting]: JSON.parse(value) })));
  },
  offer: (id, { args, api, context }) =>
    offerStudio(
      id,
      args.to ?? "everywhere",
      args.offered !== false,
      api,
      context,
    ),
  show: (id, { host, args, api }) => {
    host.show(id, {
      screen: args.screen ?? "",
      params: Object.fromEntries(
        Object.entries(JSON.parse(args.params ?? "{}")).map(([key, value]) => [
          key,
          String(value),
        ]),
      ),
      conversationId: Number(api.conversationId),
    });
    return text(
      "Shown to the person, if they have this conversation or the studio open.",
    );
  },
  stop: async (id, { host, args }) => {
    await host.stopJob(id, args.job ?? 0);
    return text(show(host.get(id)));
  },
  undo: async (id, { host }) => {
    const { text: said, isError } = await host.undo(id, {});
    return isError === true ? refusal(said) : text(said);
  },
  saves: async (id, { host }) =>
    text(
      (await host.saves(id)).map(showSave).join("\n") || "No save points yet.",
    ),
  back: async (id, { host, args }) => {
    const left = await host.back(id, args.save ?? 0);
    return text(
      [
        show(host.get(id)),
        ...(left.length === 0
          ? []
          : [`These did not go back: ${left.join(", ")}`]),
      ].join("\n"),
    );
  },
  check: async (id, { host }) => {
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
  },
  reload: async (id, { host }) => text(show(await host.reload(id))),
  errors: (id, { host }) => {
    const problems = host.problems(id);
    return text(
      [
        show(host.get(id)),
        ...problems.map(showProblem),
        ...(problems.length === 0
          ? ["No errors since Workstation started."]
          : []),
      ].join("\n\n"),
    );
  },
} satisfies Record<string, OneAction>;

export type StudioAction = keyof typeof ANY | keyof typeof ONE;

const isOne = (action: StudioAction): action is keyof typeof ONE =>
  Object.hasOwn(ONE, action);

export function act(action: StudioAction, call: Call): Promise<Said> | Said {
  if (!isOne(action)) return ANY[action](call);
  const id = call.args.id?.trim() ?? "";
  if (id === "") return refusal("Give the studio's id from list.");
  return ONE[action](id, call);
}
