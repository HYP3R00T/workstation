// The `studios` tool: an agent makes a studio from the template, switches studios on and off, reloads them and reads
// their errors (actions.ts); `studio_screen` (screen.ts) looks at one. Switching on one the agent did not make in this
// conversation, or one that asks for something, waits for the owner's yes. The design note is docs/designs/studios.md.
import { defineExtension, defineTool } from "../../../models/engine/durable.ts";
import {
  bool,
  int,
  obj,
  oneOf,
  opt,
  str,
} from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { studioTools } from "../lent.ts";
import { act } from "./actions.ts";
import { SCREEN_TOOL, screenTool } from "./screen.ts";
import { refusal } from "./show.ts";

const NAME = "studios";

const studiosTool = defineTool({
  name: NAME,
  deferred: true,
  description:
    'Studios are small apps inside Workstation, each a folder of code with screens for the person and tools for agents. When someone wants a place to do a kind of work (edit videos, track reading, sort photos), make one. action "list": every studio, its state, folder, error, and the programs it needs that are not installed. "create": a new working studio from the template, switched on; give its name and a one-line description, then edit its files, which load as you save; a folder too when it belongs elsewhere, such as a repository of its own, which asks the person. "add": run a studio that is kept in another folder, from there, which asks the person; "forget" takes it off the list and leaves its folder. "install": an add-on someone shared, from its link (a git repository, or a folder in one); the person sees what it holds and asks for before anything of it is here. "update": look for a newer version of one that came from a link, and show the person what changes; "remove" takes such a one off. "on" and "off" switch one; "on" asks the person first for a studio you did not make in this conversation, or when its studio.json asks for something new (folders, network, programs, other studios, sound, microphone, asksAgents), without which it uses only its own code and data. "reload": load it again now. "errors": its newest errors, with their place in its code. Errors its screens make in the browser are not among them: see studio_screen. "set": change one of its settings, but not a secret, which the person gives in Preferences, Studios & widgets. "show": open one of its screens for the person, or move it to another place with params, while they watch. "stop": stop one of its background jobs, by its number from list. "undo": take back the last change made to its data, by whoever made it. "saves": the save points of its code, one for each time it loaded without an error; "back": put the code back as it was at one, which can be taken back the same way. Its data stays. "check": before its code goes to others, the files that would go, and the keys, private places and missing packages in them. "offer": its tools are on in its own project only; switch them on elsewhere too, which asks the person, or off again.',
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
  execute: async ({ action, ...args }, api, context) => {
    const { host } = studioTools;
    if (host === undefined) return refusal("Studios are not running.");
    try {
      return await act(action, { host, args, api, context });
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
