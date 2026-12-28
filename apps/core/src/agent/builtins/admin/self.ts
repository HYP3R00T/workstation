// admin_self: a coordinator's own notes and files.

import { bool, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { updateSelf } from "./coordinator.ts";
import { COLOR_HINT } from "./items.ts";
import { scopeId } from "./scope.ts";
import { adminTool, need } from "./tool.ts";

export const adminSelf = adminTool({
  name: "admin_self",
  label: "Own notes and files",
  summary:
    "Keep and drop the coordinator's notes, change its own name, color and files, start it afresh, and open its files in your editor.",
  description:
    'Your own notes and files. remember: keep a short note (`text`) for next time: a preference the owner stated, a decision, where something lives. It is in your instructions from your next answer, and the owner can see and edit it. Never store secrets, and keep what is private about the owner out of a project\'s notes. forget: drop a note by its `id`. update: change yourself, only when the owner asks; every change is kept in history and can be undone. The global coordinator: its name, color, or one of its files (persona: who you are and your voice; operating: how you work; topics/<name>.md: details read when needed), or clear its conversation (needs \'full\' mode). A project\'s Lead: its own lead.md (file "lead"), how it runs this project. Write a file whole with `write`, or change one passage with `replace` and `with`. open, only for the global coordinator: open a `file` on the owner\'s screen, in the editor they use, when they ask to see or edit it: "notes", "persona", "operating", "topics/<name>.md", or the full path of a project\'s notes.md or lead.md in the owner\'s folder. Only Markdown files that are there; what the owner changes in one counts from your next answer.',
  parameters: obj({
    action: oneOf(["remember", "forget", "update", "open"]),
    text: opt(
      str({ description: "remember: the note, one or two sentences." }),
    ),
    id: opt(str({ description: "forget: the note's id, such as 3f9a1c2e." })),
    file: opt(
      str({
        description:
          'update: "persona", "operating" or "topics/<name>.md" (global coordinator), or "lead" (a project\'s Lead). open: the file\'s name, or its full path.',
      }),
    ),
    write: opt(str({ description: "update: the file's whole new text." })),
    replace: opt(
      str({
        description:
          "update: a passage copied exactly from the file, there once, to replace with `with`.",
      }),
    ),
    with: opt(str({ description: "What replaces `replace`." })),
    name: opt(str({ description: "update: the coordinator's new name." })),
    instructions: opt(
      str({
        description:
          "update: new general instructions (the Instructions section of persona.md). Pass empty string to clear.",
      }),
    ),
    color: opt(str({ description: COLOR_HINT })),
    clear: opt(
      bool({
        description:
          "update: true clears the coordinator's conversation and starts fresh (requires 'full' mode).",
      }),
    ),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    if (args.action === "update") return updateSelf(args, w, ops);
    if (args.action === "open") {
      if (w.scope.kind !== "global")
        throw new Error("Only the global coordinator can do this.");
      const path = await ops.host.coordinatorFiles.ownFile(
        need(args.file, "the file"),
      );
      return `Opened ${path} in ${await ops.openFile(path)}.`;
    }
    if (args.action === "forget") {
      const id = need(args.id, "the note's id");
      await ops.host.notes.forget(
        id.trim().replace(/^\[|\]$/g, ""),
        scopeId(w),
      );
      return `Forgot [${id}].`;
    }
    const text = (args.text ?? "").trim();
    if (text === "") throw new Error("Write the note.");
    if (text.length > 2000)
      throw new Error("Keep a note under 2000 characters.");
    const note = await ops.host.notes.remember(scopeId(w), text, w.caller);
    return `Noted [${note.id}].`;
  },
});
