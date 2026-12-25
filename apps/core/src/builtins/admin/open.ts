// admin_open: one of Athena's own files on the owner's screen, in the editor they use.

import { obj, str } from "../../engine/schema.ts";
import { adminTool } from "./tool.ts";

export const adminOpen = adminTool({
  name: "admin_open",
  deferred: true,
  globalOnly: true,
  label: "Open in the editor",
  summary:
    "Open one of the coordinator's own files, or a project's notes, in your editor.",
  description:
    'Open a file on the owner\'s screen, in the editor they use, when they ask to see or edit it. Your own files: "notes", "persona", "operating" or "topics/<name>.md". For a project, the full path of its notes.md or lead.md in the owner\'s folder. Only Markdown files that are there; what the owner changes in one counts from your next answer.',
  parameters: obj({
    file: str({ description: "The file's name, or its full path." }),
  }),
  replay: "unsafe",
  act: async (args, _w, ops) => {
    const path = await ops.host.coordinatorFiles.ownFile(args.file);
    return `Opened ${path} in ${await ops.openFile(path)}.`;
  },
});
