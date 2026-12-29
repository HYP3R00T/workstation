// What an agent does with a studio only after the person's yes: switching one on, taking in or making one elsewhere, and
// offering its tools in more places.
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { given } from "../../../base/shared/given.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import type { ToolExecutionApi } from "../../../models/engine/durable.ts";
import { askPerson, WAITING } from "../agree.ts";
import { studioTools } from "../lent.ts";
import { asksText, refusal, show, text } from "./show.ts";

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
export const placeOf = (path: string): string => {
  const full = path.trim().replace(/^~(?=\/)/, homedir());
  if (!isAbsolute(full)) throw new Error("Give the folder's full path.");
  return resolve(full);
};

/** Takes in a studio kept elsewhere, or makes one there, once the person agrees. */
export async function elsewhere(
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
export async function offerStudio(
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
