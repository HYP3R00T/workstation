// Studios: the apps the owner adds to Workstation.
import { z } from "zod";
import { AbilityCard } from "./ability.ts";
import { WidgetInfo } from "./widgets.ts";

/** One of a studio's settings, with its value. A secret says only whether it is given. */
export const StudioSettingInfo = z.object({
  key: z.string(),
  label: z.string(),
  info: z.string().optional(),
  type: z.enum(["text", "number", "switch", "choice", "secret"]),
  options: z
    .array(z.object({ value: z.string(), label: z.string() }))
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

export type StudioSettingInfo = z.infer<typeof StudioSettingInfo>;

/** An entry a studio adds to the command palette: it opens a screen, or starts a conversation with a prompt. */
export const StudioCommandInfo = z.object({
  id: z.string(),
  title: z.string(),
  keywords: z.string().optional(),
  screen: z.string().optional(),
  prompt: z.string().optional(),
});

export type StudioCommandInfo = z.infer<typeof StudioCommandInfo>;

/** Something a studio's agents and the person can both do: a tool, a button and a palette command. */
export const StudioActionInfo = z.object({
  /** The tool's name, without the studio's prefix. */
  name: z.string(),
  title: z.string(),
  icon: z.string().optional(),
  /** In the palette: it needs no argument. */
  palette: z.boolean(),
});

export type StudioActionInfo = z.infer<typeof StudioActionInfo>;

/** `POST /api/studios/:id/actions/:name`: the person does it. */
export const DoStudioAction = z.object({
  args: z.record(z.string(), z.unknown()).default({}),
});

export type DoStudioAction = z.infer<typeof DoStudioAction>;

export const StudioActionResult = z.object({
  text: z.string(),
  isError: z.boolean().optional(),
  /** What it answered as data. */
  data: z.unknown().optional(),
  /** What it changed can be taken back with this. */
  step: z.number().int().optional(),
});

/** `POST /api/studios/:id/undo`: the newest change, or `step`; `redo` does again what was taken back last. */
export const UndoStudio = z.object({
  step: z.number().int().optional(),
  redo: z.boolean().optional(),
});

export type UndoStudio = z.infer<typeof UndoStudio>;

export type StudioActionResult = z.infer<typeof StudioActionResult>;

/** What a studio may bring, in the order it is listed, with the words for it. */
export const STUDIO_PARTS = {
  screens: "Screens",
  widgets: "Widgets",
  skills: "Skills",
  agents: "Agents",
  hooks: "Hooks",
  tools: "Tools",
  mcp: "MCP servers",
  commands: "Commands",
  schedules: "Schedules",
  providers: "Models",
} as const;

export type StudioPart = keyof typeof STUDIO_PARTS;

/** What a studio asks for beyond its own two folders, in a few words each. */
export const StudioAsks = z.object({
  words: z.array(z.string()),
  /** What a yes is to. */
  mark: z.string(),
  /** Without this it does not run. */
  agreed: z.boolean(),
});

export type StudioAsks = z.infer<typeof StudioAsks>;

/** One piece of a studio's long work. */
export const StudioJobInfo = z.object({
  id: z.number().int(),
  /** Its kind, as the studio registered it. */
  name: z.string(),
  label: z.string(),
  state: z.enum(["waiting", "running", "done", "failed", "stopped"]),
  /** When it was asked for, first ran, and ended. */
  at: z.number(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  /** From 0 to 1, when it says. */
  progress: z.number().optional(),
  /** What it is at; once it ended, what came of it. */
  text: z.string().optional(),
});

export type StudioJobInfo = z.infer<typeof StudioJobInfo>;

/** `GET /api/studios/<id>/saves`: how a studio's code was once, to go back to. */
export const StudioSave = z.object({
  id: z.number().int(),
  at: z.number(),
  /** What its studio.json said then. */
  version: z.string(),
  /** It loaded; else it is how the code was before someone went back. */
  worked: z.boolean(),
  /** What differs from the one before, and how many more files do. */
  files: z.array(z.string()),
  more: z.number().int(),
  /** The code is like this now. */
  now: z.boolean().optional(),
});

export type StudioSave = z.infer<typeof StudioSave>;

/**
 * Its project still works in the folder the studio had before. With the person's yes it goes to `to`, which its agents may
 * then change.
 */
export const StudioMove = z.object({
  from: z.array(z.string()),
  to: z.string(),
  /** What is changed there can start programs outside Workstation's fence. */
  starts: z.literal(true).optional(),
});

export type StudioMove = z.infer<typeof StudioMove>;

/** A studio Core found in its studio folders: `GET /api/studios`. The design note is docs/designs/studios.md. */
export const StudioInfo = z.object({
  /** Its folder-safe name, from its manifest. */
  id: z.string(),
  name: z.string(),
  description: z.string(),
  card: AbilityCard.optional(),
  version: z.string(),
  /** Where its code is. */
  folder: z.string(),
  enabled: z.boolean(),
  /** Its project, made when it was first switched on. */
  projectId: z.string().optional(),
  /** It has a part that runs in the web app: screens, widgets or cards. */
  hasWeb: z.boolean(),
  widgets: z.array(WidgetInfo).optional(),
  /** What it brings. */
  parts: z.array(
    z.enum(Object.keys(STUDIO_PARTS) as [StudioPart, ...StudioPart[]]),
  ),
  settings: z.array(StudioSettingInfo).optional(),
  commands: z.array(StudioCommandInfo).optional(),
  /** While it runs. */
  actions: z.array(StudioActionInfo).optional(),
  /** Bumped by every good build of its screens; the app reloads them when it changes. */
  webVersion: z.number().int().nonnegative().optional(),
  /** Its long work: what waits and runs, then the newest that ended. */
  jobs: z.array(StudioJobInfo).optional(),
  /** What other studios may use of it. */
  offers: z
    .array(
      z.object({
        name: z.string(),
        description: z.string(),
        change: z.boolean().optional(),
      }),
    )
    .optional(),
  asks: StudioAsks.optional(),
  move: StudioMove.optional(),
  /** The link it was installed from, for one that was. */
  from: z.string().optional(),
  /** Why it is not running, or why its last change was not taken: a load error or a build error. */
  error: z.string().optional(),
  /** Its Core part is running, or rests and starts again for whatever comes. */
  running: z.boolean(),
  /** It rests: it has no process now. */
  resting: z.literal(true).optional(),
  /** The programs it needs that are not installed here. */
  missing: z.array(z.string()).optional(),
});

export type StudioInfo = z.infer<typeof StudioInfo>;

export const StudioList = z.object({
  studios: z.array(StudioInfo),
  /** Folders Core looks in for studios besides its own, each holding studio folders. */
  folders: z.array(z.string()),
  /** Core's own studio folder, always looked in. */
  home: z.string(),
  /** Every folder Core looks in, its own first, with how many studios are in it or one level down. */
  places: z.array(
    z.object({
      folder: z.string(),
      studios: z.number().int(),
      exists: z.boolean(),
    }),
  ),
  /** The studios the person took off the list, which are still where they were. */
  removed: z.array(
    z.object({ folder: z.string(), id: z.string(), name: z.string() }),
  ),
  /** Studios left out because `used` has the same one. */
  doubles: z.array(
    z.object({ folder: z.string(), name: z.string(), used: z.string() }),
  ),
  /** Other folders whose studio.json cannot be read, and why. */
  unreadable: z.array(z.object({ folder: z.string(), error: z.string() })),
});

export type StudioList = z.infer<typeof StudioList>;

export const AddOnChange = z.object({
  path: z.string(),
  kind: z.enum(["added", "changed", "removed"]),
});

export type AddOnChange = z.infer<typeof AddOnChange>;

/** What is behind a link, before it is installed or takes the place of what is. */
export const AddOnLook = z.object({
  /** What a yes is to: these files, and what they ask for. */
  mark: z.string(),
  url: z.string(),
  ref: z.string().optional(),
  path: z.string().optional(),
  commit: z.string(),
  id: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  parts: StudioInfo.shape.parts,
  /** It has code that runs on this computer. */
  runs: z.boolean(),
  /** What it asks for beyond its own code and data. */
  asks: z.array(z.string()),
  /** What to know before a yes. */
  notes: z.array(z.string()),
  files: z.number().int(),
  size: z.number(),
  /** Against what is installed now. */
  update: z
    .object({
      files: z.array(AddOnChange),
      diff: z.string(),
      asksNew: z.array(z.string()),
    })
    .optional(),
});

export type AddOnLook = z.infer<typeof AddOnLook>;

/**
 * `POST /api/add-ons/look`: a look at what is behind a link, or the choices where the repository holds several. It answers
 * 404 for a repository that is not there or private.
 */
export const LookAtLink = z.object({
  link: z.string().min(1).max(2000),
  /** One of the choices. */
  folder: z.string().max(400).optional(),
  /** The person's yes to using their own git sign-in for this repository, also when it is updated. */
  signIn: z.boolean().optional(),
});

export type LookAtLink = z.infer<typeof LookAtLink>;

/** One of several add-ons in a repository, in its own words. */
export const AddOnChoice = z.object({
  folder: z.string(),
  name: z.string(),
  description: z.string(),
});

export type AddOnChoice = z.infer<typeof AddOnChoice>;

/** `GET` and `PUT /api/add-ons`: the repositories the person keeps a list of, each a link. */
export const AddOnList = z.object({
  repositories: z.array(z.string().min(1).max(2000)).max(200),
});

export type AddOnList = z.infer<typeof AddOnList>;

/** `POST /api/add-ons`: the person's yes to what they were shown. */
export const InstallAddOn = z.object({ mark: z.string() });

export type InstallAddOn = z.infer<typeof InstallAddOn>;

/** Something to look at before a studio's code goes to others, with the files and lines it is in. */
export type ShareNote = { words: string; places: string[]; more: number };

/** `GET /api/studios/:id/share`: its code as others would get it. */
export type ShareLook = {
  /** What the files are, so that what is exported is what was shown. */
  mark: string;
  files: { path: string; size: number }[];
  notes: ShareNote[];
};

/** One error of a studio. */
export const StudioProblem = z.object({
  /** Building or loading its code, starting it, or while it ran. */
  kind: z.enum(["build", "start", "run"]),
  message: z.string(),
  /** Where in its code, as far as is known. */
  stack: z.string().optional(),
  /** When it last happened, and how often. */
  at: z.number(),
  times: z.number().int().positive(),
});

export type StudioProblem = z.infer<typeof StudioProblem>;

/** `GET /api/studios/:id/problems`: its newest errors since Core started, newest first. */
export const StudioProblems = z.object({ problems: z.array(StudioProblem) });

export type StudioProblems = z.infer<typeof StudioProblems>;

/** `PUT /api/studios/:id`. */
export const SetStudio = z.object({
  enabled: z.boolean(),
  /** The mark of what it asks for, as the person saw it: their yes. */
  agreed: z.string().optional(),
  /** Where its project goes (`move.to`), as the person saw it: their yes. */
  moveTo: z.string().optional(),
});

export type SetStudio = z.infer<typeof SetStudio>;

/** `PUT /api/studios/:id/settings`: new values by key; null goes back to the default, or takes a secret away. */
export const SetStudioSettings = z.object({
  settings: z.record(
    z.string(),
    z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()]),
  ),
});

export type SetStudioSettings = z.infer<typeof SetStudioSettings>;

/** `PUT /api/studio-folders`: the extra folders, the whole list. */
export const SetStudioFolders = z.object({
  folders: z.array(z.string().min(1)).max(20),
});

export type SetStudioFolders = z.infer<typeof SetStudioFolders>;

/** `POST /api/studio-folders/back`: lists a removed studio again, switched off. */
export const PutBackStudio = z.object({ folder: z.string().min(1) });

export type PutBackStudio = z.infer<typeof PutBackStudio>;

/** What a studio's stream sends: its screens were rebuilt, or the studio emitted an event for them. */
export const StudioStreamEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("info"), studio: StudioInfo }),
  z.object({
    kind: z.literal("event"),
    type: z.string(),
    data: z.unknown(),
  }),
  /** An agent shows one of its screens to the person, who has that conversation or the studio open. */
  z.object({
    kind: z.literal("show"),
    screen: z.string(),
    params: z.record(z.string(), z.string()),
    conversationId: z.number().int(),
  }),
]);

export type StudioStreamEvent = z.infer<typeof StudioStreamEvent>;

/** What the person has selected on a studio's screen or pointed at on a page, sent with a message. */
export const StudioSelection = z.object({
  studio: z.string().max(100),
  /** The studio's screen, or the page's address when `studio` is PAGE_STUDIO. */
  screen: z.string().max(4000),
  /** What it is called, for the person to see. */
  label: z.string().min(1).max(200),
  /** What the agent needs to find or understand it. */
  detail: z.string().max(20_000).optional(),
});

/** Stands for the web page beside a conversation, which is no studio. */
export const PAGE_STUDIO = ".page";
/** Stands for the owner's own widgets; `screen` is then the widget. */
export const WIDGET_STUDIO = ".widget";

export type StudioSelection = z.infer<typeof StudioSelection>;

/** `GET /api/studios/:id/web`: what a studio's frame runs. */
export type StudioWeb = {
  code: string;
  css: string;
  /** The start of the address of a video, sound or picture it shows, ending where the path goes. */
  media: string;
};
