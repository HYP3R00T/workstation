// `ask_to_change`: an agent asks the person to let it change a file or folder that is there to read only (safety/fence/reach.ts).
// Their yes on the card counts in that conversation for a day, for its helpers too.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { AbilityCard, AskQuestion } from "@workstation/protocol";
import { defineExtension, defineTool } from "../../../models/engine/durable.ts";
import { bool, obj, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import {
  ASK_TO_CHANGE,
  isGuarded,
  mayChange,
} from "../../../safety/fence/reach.ts";
import { allows, sandboxOf } from "../../../safety/fence/sandbox.ts";
import { withCard } from "../../tools/card.ts";
import { refusal, text } from "../admin/tool.ts";
import { askPerson, WAITING } from "../agree.ts";
import { admin } from "../lent.ts";
import {
  cannotBe,
  isFolder,
  namedPath,
  shortPath,
  startsLine,
} from "./folder.ts";

const MOST_WHY = 500;

/** The card, all of it but the agent's reason as things are now. */
function question(path: string, folder: boolean, why: string): AskQuestion {
  return {
    title: `Let me change ${shortPath(path)}?`,
    message: [
      folder
        ? "Everything in this folder, in this conversation, for a day."
        : "This file, in this conversation, for a day.",
      ...startsLine(path),
      // Last, so that no words of the agent's stand before Core's.
      `Why: ${why}`,
    ].join("\n\n"),
    kind: "confirm",
    cardOnly: true,
  };
}

const CARD: AbilityCard = {
  use: "A file or folder you can only read, or a command that said the file system is read-only.",
  avoid: "The project's and Workstation's own folders, which are open.",
  with: ["bash", "write", "edit"],
};

const changeTool = defineTool({
  name: ASK_TO_CHANGE,
  description: withCard(
    "Ask the person to let you change a file or folder outside Workstation's and the projects' folders, which you can otherwise only read. After their yes you can change it in this conversation for a day. Name the smallest place that does the job.",
    CARD,
  ),
  parameters: obj({
    path: str({ description: "The file or folder." }),
    why: str({
      description:
        "What you want to change there and why, in a sentence or two of plain words. The person reads it.",
      minLength: 1,
      maxLength: MOST_WHY,
    }),
    folder: opt(
      bool({ description: "It is not there yet, and is to be a folder." }),
    ),
  }),
  // What asks the person sleeps until they answer, which a script cannot.
  callers: ["model"],
  replay: "safe",
  async execute({ path: named, why, folder: make = false }, api, context) {
    const host = admin.ops?.host;
    const cwd = api.env?.cwd;
    if (host === undefined || cwd === undefined)
      return refusal("There is no folder to work in.");
    const id = Number(api.conversationId);
    const path = namedPath(named, cwd);
    const box = sandboxOf(cwd, id);
    const open =
      box === undefined ? mayChange(path, id) : allows(box, path, true);
    if (open && !isGuarded(path))
      return text(`You can change ${path} already.`);
    const closed = cannotBe(path);
    if (closed !== undefined)
      return refusal(
        `Nobody can let you change ${path}: ${closed}. Do not look for a way round it. Name a smaller place, or show the person the change.`,
      );
    const there = isFolder(path);
    const asked = question(path, there || make, why);
    const said = await askPerson(
      asked,
      "a project's settings, by adding the folder",
      api,
      context,
    );
    if (said.kind === "wait") return WAITING;
    if (said.kind === "no") return refusal(said.why);
    // Meanwhile a link may lead elsewhere, or a file there now start programs.
    if (JSON.stringify(said.question) !== JSON.stringify(asked))
      return refusal(`${path} is not what it was when you asked. Ask again.`);
    try {
      // The fence can open only what is there.
      if (there || make) mkdirSync(path, { recursive: true });
      else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, "", { flag: "a" });
      }
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
    await host.places.allow(id, path);
    return text(
      `You can change ${path} now, in this conversation, for a day. ${there || make ? "Go on." : "Go on with write or edit: a command that replaces the file whole would need its folder."}`,
    );
  },
});

export function changeGroup(): ToolGroupEntry {
  return {
    id: "change",
    name: "Other folders",
    description: "Ask you before it changes a file outside the projects.",
    kind: "builtin",
    needsFolder: true,
    tools: [
      {
        name: changeTool.name,
        label: "Ask to change",
        description:
          "Ask you to let it change a file or folder that is not in a project, in one conversation, for a day.",
        enabledByDefault: true,
        card: CARD,
      },
    ],
    extension: defineExtension({
      name: "workstation-change",
      tools: [changeTool],
    }),
    registrations: [changeTool],
  };
}
