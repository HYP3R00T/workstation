// The `studios` tool's part for add-ons from a link: the agent looks, the person sees on a card what it holds and asks
// for, or what an update changes, and only what they saw is put in place (apps/studios/add-ons/add-ons.ts).
import type { AddOnLook, StudioInfo } from "@workstation/protocol";
import { STUDIO_PARTS } from "@workstation/protocol";
import type { AddOns } from "../../../apps/studios/add-ons/add-ons.ts";
import { RequestError } from "../../../base/shared/errors.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import type { ToolExecutionApi } from "../../../models/engine/durable.ts";
import { barred } from "../../../safety/fence/network.ts";
import { askPerson, WAITING } from "../agree.ts";

const MOST_FILES = 25;
const MARK = "workstation.add-on";

export type AddOnAnswer =
  | typeof WAITING
  | { refused: string }
  | { done: StudioInfo }
  | { said: string };

const list = (title: string, items: readonly string[]) =>
  items.length === 0 ? [] : ["", title, ...items.map((item) => `- ${item}`)];

/** The card's text: the link's own words are the add-on's, all else is what Core found. */
export function lookText(look: AddOnLook): string {
  const { update } = look;
  const files = update?.files ?? [];
  return [
    `Version ${look.version}, from ${look.url}${look.path === undefined ? "" : `, folder ${look.path}`}${look.ref === undefined ? "" : `, ${look.ref}`}, commit ${look.commit.slice(0, 10)}.`,
    ...(update !== undefined || look.description === ""
      ? []
      : [`It says of itself: ${look.description}`]),
    ...(look.parts.length === 0
      ? []
      : [
          `Brings: ${look.parts.map((part) => STUDIO_PARTS[part].toLowerCase()).join(", ")}.`,
        ]),
    ...(look.runs ? ["Its code runs on this computer."] : []),
    ...(update === undefined
      ? list(
          "It asks to:",
          look.asks.length === 0
            ? ["Use only its own code and data"]
            : look.asks,
        )
      : list("It newly asks to:", update.asksNew)),
    ...list("Changed files:", [
      ...files
        .slice(0, MOST_FILES)
        .map(({ path, kind }) => `${path} (${kind})`),
      ...(files.length > MOST_FILES
        ? [`${files.length - MOST_FILES} more`]
        : []),
    ]),
    ...(update === undefined
      ? []
      : ["", "Every changed line is in Preferences, Studios & widgets."]),
    ...list("To know:", look.notes),
  ].join("\n");
}

/** Installs what is behind a link, or updates the add-on `id`, after the person's yes to what it is. */
export async function installAddOn(
  addOns: AddOns,
  from: { link: string } | { id: string },
  api: ToolExecutionApi,
  context: Context,
): Promise<AddOnAnswer> {
  const mark = await api.memo<string>(MARK, context);
  let look = mark === undefined ? undefined : addOns.looked(mark);
  if (mark !== undefined && look === undefined)
    return { refused: "What was looked at is gone. Start again." };
  if (look === undefined) {
    const reach = (host: string) => barred(api.env?.cwd, host);
    const found =
      "link" in from
        ? await addOns.look(from, reach).catch((error) => {
            // Not there without a sign-in.
            if (error instanceof RequestError && error.status === 404)
              return `${error.message} If it is private, the person can add it in Preferences, Studios & widgets, with their own git sign-in.`;
            throw error;
          })
        : await addOns.lookForUpdate(from.id, reach);
    if (typeof found === "string") return { refused: found };
    look = found;
    if (look === undefined) return { said: "It is up to date." };
    await api.memo(MARK, look.mark, context);
  }
  const said = await askPerson(
    {
      title: `${look.update === undefined ? "Install" : "Update"} ${look.name}?`,
      message: lookText(look),
      kind: "confirm",
      cardOnly: true,
    },
    "Preferences, Studios & widgets",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return { refused: said.why };
  return { done: await addOns.install(look.mark) };
}

export async function removeAddOn(
  addOns: AddOns,
  { id, name }: { id: string; name: string },
  api: ToolExecutionApi,
  context: Context,
): Promise<AddOnAnswer> {
  addOns.check(id);
  const said = await askPerson(
    {
      title: `Remove ${name}?`,
      message:
        "Its settings and keys are deleted. Its code and data are put aside, not deleted.",
      kind: "confirm",
      cardOnly: true,
    },
    "Preferences, Studios & widgets",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return { refused: said.why };
  const { aside } = await addOns.remove(id);
  return { said: `Removed. Put aside: ${aside.join(", ")}` };
}
