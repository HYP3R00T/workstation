// What a studio may use of Workstation, and the only platform package a studio imports. A studio imports it with
// `import type`, so its code needs nothing at run time but what Core and the app hand it. The design note is
// docs/designs/studios.md.

import type { StudioEngine, StudioSound } from "./engines.ts";

/** The version of this API, for Core. Raise it when a change here breaks studios written before. */
export const STUDIO_API = 1;

/** `studio.json`, at the top of a studio's folder. */
export type StudioManifest = {
  /** Folder-safe: lower-case letters, digits and dashes. Everything the studio registers is named under it. */
  id: string;
  name: string;
  description?: string;
  /** When to use it, when something else is better, and what it goes well with, for agents and people choosing. */
  card?: { use?: string; avoid?: string; with?: string[] };
  version?: string;
  /** The version of the studio API it is written for, now 1. Core does not run it with another. */
  api: number;
  /** Its Core part, relative to the folder: a module whose default export is `activate(ctx: StudioContext)`. */
  core?: string;
  /**
   * Its screens, relative to the folder: a module whose default export is `activate(ctx: StudioWebContext)`, or an HTML
   * page, which becomes the one screen `main` as it is. What the page fetches from its own server goes to the studio's
   * routes, and `window.workstation` is that `ctx`.
   */
  web?: string;
  /** False when its web part has no screen, only widgets or cards: it is then no place to open. */
  screens?: boolean;
  /** Cards for Home and for a project's page. Its web part draws each with `ctx.widgets.add`. */
  widgets?: StudioWidget[];
  /**
   * The programs it runs, by the name typed in a shell, such as `ffmpeg`. Those not installed are pointed out. What each
   * keeps under its own name in the home folder, such as a sign-in, is there to read.
   */
  programs?: string[];
  /**
   * Folders beside its own two: its code, which it reads, and `ctx.dataFolder`, which it changes. Nothing else of the
   * person's is there. A folder is a path (`~/Music`), the value of a text setting, or those added to its project.
   */
  folders?: StudioFolder[];
  /** The sites its Core part and its programs reach, such as `api.github.com` or `*.github.com`, or `true` for any. None if absent. */
  network?: string[] | true;
  /** It plays sound on the computer's speakers, from a program such as `mpv` that knows PulseAudio. */
  sound?: boolean;
  /** It records from a microphone, or what the computer plays, with a program such as `parecord`. It can play too. */
  microphone?: boolean;
  /** What other studios may use of this one. Its Core part answers each with `ctx.offers.add`. */
  offers?: StudioOffer[];
  /** What it uses of other studios, with `ctx.studios.call`. */
  uses?: StudioUse[];
  /** It uses `ctx.conversations`: agents it gives work to are not held to the limits above. */
  asksAgents?: boolean;
  /** A folder of skills, each a folder with a SKILL.md, found while the studio is on. */
  skills?: string;
  /** A folder of agent profiles, one Markdown file each, found while the studio is on. */
  agents?: string;
  /** A folder of hooks, one Markdown file each. Each stays off until the person says yes to it. */
  hooks?: string;
  /** A folder of tools made of a script, one Markdown file each. Each waits for the person's yes. */
  tools?: string;
  /** A folder of MCP servers, one JSON file each. Each waits for the person's yes. */
  mcp?: string;
  /** What the person sets in its menu in Preferences, Studios & widgets. Its Core part reads the values with `ctx.settings`. */
  settings?: StudioSetting[];
  /** Entries for the command palette. */
  commands?: StudioCommand[];
  /** Work that starts by itself. Each stays off until the person switches it on under Schedules. */
  schedules?: StudioSchedule[];
  /** Servers of models that speak OpenAI's chat API. */
  providers?: StudioProvider[];
};

/** The person agrees to these before the studio runs, and again when they change. `why` is shown to them. */
export type StudioFolder = (
  | { path: string }
  | { setting: string }
  | { project: true }
) & { write?: boolean; why?: string };

export type StudioOffer = {
  /** Such as `cards`. */
  name: string;
  /** What it is, what it takes and what it answers, for whoever builds a studio that uses it. */
  description: string;
  /** It changes this studio's data. */
  change?: boolean;
};

export type StudioUse = {
  /** The other studio's id. */
  studio: string;
  offer: string;
  /** Needed for an offer that changes something. */
  change?: boolean;
  why?: string;
};

export type StudioWidget = {
  id: string;
  title: string;
  /** The name of a Lucide icon, such as `git-branch`. */
  icon?: string;
  /**
   * Its width in twelfths of the page and its height in rows of 84 pixels. `[4, 3]` if absent. One with a `file` is as
   * high as what it shows, and the rows are the most it takes; one the web part draws always takes them.
   */
  size?: [number, number];
  /**
   * An Astro component in the studio's folder, such as `widgets/now.astro`, that draws it. Absent: the web part draws it
   * with `ctx.widgets.add`, which keeps the studio awake while the widget shows.
   */
  file?: string;
};

export type StudioSetting = {
  /** Letters and digits, such as `apiKey`. */
  key: string;
  label: string;
  /** A few words behind the info mark. */
  info?: string;
} & (
  | { type: "text"; default?: string }
  | { type: "number"; default?: number; min?: number; max?: number }
  | { type: "switch"; default?: boolean }
  | {
      type: "choice";
      options: { value: string; label: string }[];
      default: string;
    }
  /** Kept encrypted with the person's secrets: shown to nobody, masked in every tool result. */
  | { type: "secret" }
);

/** Opens a screen, or starts a conversation in the studio's project with `prompt`. */
export type StudioCommand = {
  id: string;
  title: string;
  /** More words it is found by. */
  keywords?: string;
} & ({ screen: string; prompt?: never } | { prompt: string; screen?: never });

export type StudioSchedule = {
  id: string;
  title: string;
  /** Sent to a new conversation in the studio's project; `$skill` and `#agent` work in it. */
  prompt: string;
  when:
    | { kind: "every"; amount: number; unit: "minutes" | "hours" }
    /** Five fields: minute, hour, day of month, month, day of week. */
    | { kind: "cron"; expression: string; timezone?: string }
    /** A new file in a folder. */
    | { kind: "file"; folder: string; match?: string };
};

export type StudioProvider = {
  id: string;
  name: string;
  /** Such as `http://localhost:8080/v1`. */
  address: string;
  /** The server asks for a key, which the person gives under Models. */
  key?: boolean;
  models: {
    id: string;
    name?: string;
    contextWindow?: number;
    images?: boolean;
    reasoning?: boolean;
  }[];
};

export type * from "./engines.ts";

/** JSON Schema of a tool's arguments, as the model is offered it. */
export type JsonSchema = { readonly [keyword: string]: unknown };

/** What a tool's call returns: text for the model, or a refusal it reads as an error. */
export type ToolResult =
  | string
  | {
      text: string;
      isError?: boolean;
      /**
       * The same as data, a JSON value: its card is drawn from it, a button's code reads it (`ctx.actions.data`), and a
       * script gets it in place of the text when the tool says its shape in `returns`. A card gets at most 100,000
       * characters of JSON, or none.
       */
      data?: unknown;
      /**
       * Takes back what it did outside the database and the storage, such as a file it moved. Changes in those two are
       * taken back without it. For it to be done again after that, return what does so, and from that what takes it back.
       */
      undo?: UndoChange;
    };

/** Takes back a change; what it returns, if anything, makes the change again. */
export type UndoChange = () => void | UndoChange | Promise<void | UndoChange>;

export type DatabaseValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | Uint8Array;

export type StudioTool<Args = Record<string, unknown>> = {
  /** As the model calls it. Core puts the studio's id in front: `video_cut` for a tool `cut` of studio `video`. */
  name: string;
  /** A short label for the tool lists. */
  label?: string;
  /** What it does and when to use it, for the model. */
  description: string;
  /** JSON Schema of its arguments, an object. */
  parameters: JsonSchema;
  /** JSON Schema of the `data` it returns, for scripts that call it. Each result that is no error must then fit it. */
  returns?: JsonSchema;
  /**
   * The person can do it too, with the same code: a button on a screen (`ctx.actions`), and a command in the palette
   * when it needs no argument. `label` is what both say.
   */
  action?: {
    /** The name of a Lucide icon, such as `check`. */
    icon?: string;
    /** False keeps it out of the palette. */
    palette?: boolean;
  };
  run(
    args: Args,
    call: {
      signal: AbortSignal | undefined;
      /** The conversation whose agent called it; undefined when the person did. */
      conversationId: number | undefined;
    },
  ): Promise<ToolResult> | ToolResult;
};

/** A request to one of the studio's routes, as JSON. */
export type StudioRequest = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** The path after the studio's own prefix, such as `/render`. */
  path: string;
  /** What stands in the path's named parts: `{ id: "3" }` for `/items/:id`, and `*` for all that a last `*` takes. */
  params: Record<string, string>;
  query: Record<string, string>;
  /** The parsed JSON body, if any. */
  body: unknown;
};

/** What a route answers: a JSON value (status 200), or a status with one. */
export type StudioResponse =
  | { status: number; body?: unknown }
  | Record<string, unknown>
  | unknown[]
  | string
  | number
  | boolean
  | null
  | undefined;

export type RouteHandler = (
  request: StudioRequest,
) => Promise<StudioResponse> | StudioResponse;

/** The studio's own conversations: in its project, found again by key. */
export type StudioConversations = {
  /**
   * The conversation the studio opened under `key`, or a new one in its project with `title`. One key per boundary:
   * a video version, a post. An archived or deleted one is not reused.
   */
  open(key: string, title?: string): Promise<{ id: number; created: boolean }>;
  /**
   * Sends `text` to the conversation under `key`, opening it first if needed; it waits if a run is going. The person sees
   * it there as a message the studio sent. For one they may want to change first, use `openConversation` with a `draft`.
   */
  send(
    key: string,
    text: string,
    options?: { title?: string },
  ): Promise<{ id: number }>;
  /** The conversations the studio opened, by key, that still exist. */
  list(): Promise<{ key: string; id: number; title: string; busy: boolean }[]>;
};

/** A question with a fixed kind of answer. */
export type StudioQuestion =
  | {
      type: "bool";
      instructions: string;
      criteria: { true: string; false: string };
    }
  /** `criteria` says what each choice means. */
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  /** `criteria` is the scale, from its lowest step. */
  | { type: "score"; instructions: string; criteria: string[] };

/** `confidence` and `probability` (of yes) only come from a decision model. */
export type StudioAnswer =
  | { type: "bool"; answer: boolean; probability?: number }
  | { type: "choice"; choice: string; confidence?: number }
  | { type: "score"; score: number; confidence?: number };

export type StudioModels = {
  /**
   * Asks the person's background model, a small one, and gives its text. For writing and reading that needs no tools: work
   * that does is for an agent, with `ctx.conversations.send`.
   */
  ask(
    prompt: string,
    options?: { system?: string; maxTokens?: number },
  ): Promise<string>;
  /**
   * Answers typed questions about some text: with the person's decision model, else with the background model. It fails
   * when it cannot decide, and never guesses.
   */
  decide<Name extends string>(
    about: string,
    questions: Record<Name, StudioQuestion>,
  ): Promise<Record<Name, StudioAnswer>>;
  /** Writes down what is said in a sound, with the engine the person chose. It fails while they have none. */
  hear(
    sound: StudioSound,
    options?: { /** Such as `en` or `hi`. */ language?: string },
  ): Promise<{
    text: string;
    /** Who said what and when, in seconds, from an engine that tells. */
    turns?: { start: number; end: number; speaker?: string; text: string }[];
  }>;
  /** Reads a text aloud, with the engine the person chose. */
  speak(text: string, options?: { voice?: string }): Promise<StudioSound>;
};

/** Long work that Activity shows with Stop, and that goes on after a restart. */
export type StudioJob<Args = Record<string, unknown>, Saved = unknown> = {
  name: string;
  /** What the person reads, such as "Render". `start` can give a better one for each. */
  label?: string;
  /** How many of it run side by side; the others wait. 1 if absent. */
  atOnce?: number;
  /**
   * Does it, and gives a few words on what came of it. Pass `signal` on to whatever takes long, and end soon once it is
   * aborted. After a restart it is run again from the start with the same arguments: use `saved` to skip what is done.
   */
  run(
    args: Args,
    job: {
      id: number;
      signal: AbortSignal;
      /** What `save` was last given, before it was cut off. */
      saved: Saved | undefined;
      /** Keeps how far it is, as JSON. */
      save(value: Saved): Promise<void>;
      /** `share` from 0 to 1, or undefined when nobody can say; `text` is what it is at. */
      progress(share: number | undefined, text?: string): void;
    },
  ): Promise<string | void> | string | void;
};

/** How a job stands. The newest twenty that ended are kept. */
export type StudioJobState = {
  id: number;
  name: string;
  label: string;
  state: "waiting" | "running" | "done" | "failed" | "stopped";
  /** When it was asked for, first ran, and ended, in milliseconds since the epoch. */
  at: number;
  startedAt?: number | undefined;
  endedAt?: number | undefined;
  progress?: number | undefined;
  /** What it is at; once it ended, what came of it. */
  text?: string | undefined;
};

/** What the studio's Core part is given. Everything it registers is taken back when it stops or reloads. */
export type StudioContext = {
  id: string;
  /** The studio's folder: its code. */
  folder: string;
  /** Where it keeps its data, outside its code, so the code can be reset or shared without it. */
  dataFolder: string;
  /** Its project: the folders the owner gave it, the studio's own first. They are read afresh each time. */
  project: { id: string; folders: string[] };
  tools: { register<Args>(tool: StudioTool<Args>): void };
  /** A path may have named parts, as in `/items/:id`, and end in `/*`. */
  routes: {
    get(path: string, handler: RouteHandler): void;
    post(path: string, handler: RouteHandler): void;
    put(path: string, handler: RouteHandler): void;
    patch(path: string, handler: RouteHandler): void;
    delete(path: string, handler: RouteHandler): void;
  };
  /** Sent to the studio's open screens, which receive them with `ctx.events.on` in the web part. */
  events: { emit(type: string, data?: unknown): void };
  conversations: StudioConversations;
  /** The person's models. What they cost counts in Usage under the studio's name. */
  models: StudioModels;
  /** Models it brings. Add each in `activate`. */
  engines: { add(engine: StudioEngine): void };
  /** JSON files in its data folder, written whole and atomically. */
  storage: {
    read<T>(name: string, fallback: T): Promise<T>;
    write(name: string, value: unknown): Promise<void>;
  };
  /** The days that matter in it, such as a deadline, for Coming up on Home. Each call replaces all told before. */
  dates: { set(dates: StudioDate[]): Promise<void> };
  /**
   * A SQLite database of its own, `data.sqlite` in its data folder, made when first used. The screens hear of every
   * change (`ctx.api.use` reads again), and what an action or a route changed can be undone.
   */
  db: {
    /**
     * Brings the tables up to date, at the start of `activate`: each entry runs once, ever, in order. Never change one
     * that has run; add another.
     */
    migrate(changes: string[]): void;
    /** Every row. Values take the place of each `?`. */
    all<T = Record<string, unknown>>(
      sql: string,
      ...values: DatabaseValue[]
    ): T[];
    /** The first row. */
    get<T = Record<string, unknown>>(
      sql: string,
      ...values: DatabaseValue[]
    ): T | undefined;
    /** Changes rows; `id` is the rowid of the last one added. */
    run(
      sql: string,
      ...values: DatabaseValue[]
    ): { changes: number; id: number };
    /** All of `work` or none of it. It cannot wait for anything. */
    transaction<T>(work: () => T): T;
  };
  /** Work that takes longer than a call should: register each kind in `activate`, then start it from a tool or a route. */
  jobs: {
    register<Args, Saved>(job: StudioJob<Args, Saved>): void;
    /** Answers with its id at once. `label` says what this one is, such as "Render of Holiday". */
    start(name: string, args?: unknown, label?: string): Promise<number>;
    stop(id: number): Promise<boolean>;
    list(): StudioJobState[];
  };
  /**
   * Runs `work` every `ms`, a minute at least: the first time soon after the studio starts, so look first whether
   * anything is due. Use this rather than a timer. The process of a studio that nothing needs ends, and is started
   * again for a call, a screen, a job, or this; one with a timer of its own never rests, unless that is `unref()`ed.
   */
  every(name: string, ms: number, work: () => unknown): void;
  /** Answers what other studios ask: one for each of `offers` in studio.json. What it changes can be undone here. */
  offers: {
    add<Args = unknown>(name: string, answer: (args: Args) => unknown): void;
  };
  /** Other studios, as far as `uses` in studio.json says and the person agreed. */
  studios: {
    /** Fails with why when the other one is missing, off, or does not offer this. */
    call<T = unknown>(
      studio: string,
      offer: string,
      args?: unknown,
    ): Promise<T>;
    /** Called when the data of one it uses changed. The screens read their routes again by themselves. */
    onChange(listener: (studio: string) => void): void;
  };
  /** The values of its settings: what the person set, else each one's default. A secret not given is undefined. */
  settings: {
    get<T = unknown>(key: string): T | undefined;
    /** Called after the person changed one. */
    onChange(listener: () => void): void;
  };
  /** Called when the studio is switched off, reloads, or Core stops. */
  onStop(stop: () => void | Promise<void>): void;
  log(message: string, detail?: Record<string, unknown>): void;
};

/** One day that matters, for Coming up on Home. */
export type StudioDate = {
  /** Milliseconds since the epoch. */
  at: number;
  /** For the whole day of `at`, without a time. */
  allDay?: boolean;
  title: string;
  /** It needs the person, such as something that closes. */
  attention?: boolean;
  done?: boolean;
  screen?: string;
};

/** A screen, card or component the app draws: a React function component. The app provides React. */
export type Component<Props> = (props: Props) => unknown;

/** What a studio's card for one of its tools is given. */
export type ToolCardProps = {
  /** The tool's name as the model called it. */
  name: string;
  args: Record<string, unknown>;
  /** The result's text, once it finished. */
  result?: string;
  /** The result's `data`, if it gave any. */
  data?: unknown;
  isError?: boolean;
  running: boolean;
  /** Opens one of the studio's screens beside the chat. */
  open(screen: string, params?: Record<string, string>): void;
};

export type ActionButtonProps = {
  /** The tool's name, without the studio's prefix. */
  action: string;
  args?: Record<string, unknown>;
  /** What it says, if not the action's label. */
  children?: unknown;
};

export type StudioScreenProps = {
  /** What it was opened with, such as `{ clip: "12" }`. */
  params: Record<string, string>;
};

/** What the studio's screens are given in the app. */
export type StudioWidgetProps = {
  /** The project whose page it is on; absent on Home. */
  projectId?: string;
};

export type StudioWebContext = {
  id: string;
  /** Its project, to open conversations in. */
  projectId: string | undefined;
  screens: {
    add(screen: {
      id: string;
      title: string;
      component: Component<StudioScreenProps>;
    }): void;
  };
  cards: {
    /** Draws calls of the tool `name` (without the studio's prefix) with `component` in the chat. */
    tool(name: string, component: Component<ToolCardProps>): void;
  };
  widgets: {
    /** Draws the widget `id` of studio.json. Its title and icon are drawn around it. */
    add(id: string, component: Component<StudioWidgetProps>): void;
  };
  /**
   * Reads from Workstation itself: `/api/workspace`, `/api/activity`, `/api/usage`, `/api/usage/days`,
   * `/api/git/activity`, `/api/github/pulls`, `/api/github/issues`, `/api/schedules`, `/api/agenda`,
   * `/api/machine`, `/api/studios`.
   * It changes nothing.
   */
  workstation: { get<T = unknown>(path: string): Promise<T> };
  /** Calls the studio's routes, which its Core part registered. */
  api: {
    get<T = unknown>(path: string): Promise<T>;
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    put<T = unknown>(path: string, body?: unknown): Promise<T>;
    delete<T = unknown>(path: string): Promise<T>;
    /** A React hook: what a route answers, read again whenever the database changes. */
    use<T = unknown>(path: string): { data: T | undefined; error?: string };
  };
  events: {
    /** Events the Core part emits; returns a function that stops listening. */
    on(listener: (type: string, data: unknown) => void): () => void;
  };
  /** The tools of its Core part that have `action`. */
  actions: {
    /** Does one; gives the text it answered, or fails with why not. */
    run(name: string, args?: Record<string, unknown>): Promise<string>;
    /** Does one, and gives the `data` it returned instead of its text. */
    data<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>;
    /** A button for one. It says at the foot of the window what came of it. */
    Button: Component<ActionButtonProps>;
  };
  /** Its Core part's jobs. */
  jobs: {
    /** A React hook: how each stands now. */
    use(): StudioJobState[];
    stop(id: number): Promise<void>;
  };
  open(screen: string, params?: Record<string, string>): void;
  /**
   * Says what is open or selected on the screen. It adds nothing to the person's message by itself: only when they point
   * at a part of the screen does the agent get it along with that part, to know which item it belongs to. `label` names
   * it; `detail` has ids, times, the text. Call it again when it changes, and with nothing when nothing is selected.
   * Leaving the screen clears it.
   */
  select(selection?: { label: string; detail?: string }): void;
  /**
   * Opens one of the studio's conversations beside its screen. With `draft`, that text waits in the message box, before
   * what the person typed there, for them to change and send as their own. That works only right after a press on the
   * screen, so get the id from `ctx.conversations.open`, without slow work before it.
   */
  openConversation(id: number, options?: { draft?: string }): void;
  /** A URL for a video, sound or picture in the studio's data folder or project folders, for `<video src>` or `<img src>`. */
  mediaUrl(path: string): string;
  /** The same file as bytes, for a screen that reads it itself, such as a 3D model. 256 MB at most. */
  file(path: string): Promise<Blob>;
};
