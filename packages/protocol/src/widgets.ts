// Widgets: the cards of Home and of a project's page. Those in the owner's folder, which Workstation puts its own in too,
// and those a studio brings are told of and drawn in the same way. The design is docs/designs/widgets.md.
import { z } from "zod";
import { ConversationId } from "./base.ts";

/** Its width in twelfths of the page, and the rows it may be high: it is as high as what it shows, up to that. */
export const WidgetSize = z.tuple([
  z.number().int().min(3).max(12),
  z.number().int().min(1).max(12),
]);

export type WidgetSize = z.infer<typeof WidgetSize>;

export const WidgetInfo = z.object({
  /** Where it is from and its name there: `own/usage`, `reading/queue`. */
  id: z.string(),
  title: z.string(),
  /** The name of a Lucide icon, such as `git-branch`. */
  icon: z.string().optional(),
  /** Its size where nobody chose one. */
  size: WidgetSize,
  /** The name of the studio that brought it. */
  studio: z.string().optional(),
  /** A studio's that is a file: Core makes its page, another whenever this changes. */
  page: z.number().optional(),
});

export type WidgetInfo = z.infer<typeof WidgetInfo>;

export const WIDGET_SIZE: WidgetSize = [4, 3];

/** A page that widgets sit on: Home, or a project's page. */
export const Surface = z
  .string()
  .regex(/^(home|project:[\w-]+)$/, "home, or project: and the project's ID");

export type Surface = z.infer<typeof Surface>;

/** One widget where it sits. They flow in order, each to the highest place it fits. */
export const Placed = z.object({
  widget: z.string().min(1).max(100),
  size: WidgetSize,
  /** Someone chose its height, so it keeps the rows of `size`. Any other is as high as what it shows. */
  fixed: z.literal(true).optional(),
});

export type Placed = z.infer<typeof Placed>;

export const Surfaces = z.record(Surface, z.array(Placed).max(60));

export type Surfaces = z.infer<typeof Surfaces>;

/** A widget kept as one file in the owner's `widgets/` folder. An agent writes them, so its page runs apart from the app. */
export const OwnWidget = WidgetInfo.extend({
  /** Its file. */
  path: z.string(),
  /** Changes with its page, so that a frame loads the new one. */
  version: z.string(),
  /** The conversation its answers go to. */
  conversation: ConversationId.optional(),
  /** A command that makes its data. It runs only once the person allowed it as it is now. */
  refresh: z
    .object({
      command: z.string(),
      minutes: z.number(),
      hash: z.string(),
      state: z.enum(["on", "off", "changed"]),
    })
    .optional(),
  /** Set for one that came with Workstation: whether its file was changed since, and whether a newer one came then. */
  shipped: z.object({ changed: z.boolean(), newer: z.boolean() }).optional(),
  /** Why it cannot be drawn, or what went wrong with its command. */
  problem: z.string().optional(),
});

export type OwnWidget = z.infer<typeof OwnWidget>;

export const OWN_WIDGET = "own/";

/** What Workstation's own widgets were called before they were files; a layout from then still names them so. */
const WAS: Readonly<Record<string, string>> = {
  "app/working": "own/working",
  "app/usage": "own/usage",
  "app/projects": "own/projects",
  "app/studios": "own/studios",
  "app/schedules": "own/schedules",
  "app/results": "own/results",
  "git/activity": "own/git-activity",
  "git/pulls": "own/pull-requests",
  "git/issues": "own/issues",
};

export const widgetId = (id: string): string => WAS[id] ?? id;

/** The agents' tool. A call of it with the action "show" draws the widget in the chat. */
export const WIDGETS_TOOL = "widgets";

/** The most a widget's data may be, as JSON. */
export const WIDGET_DATA_MOST = 100_000;

/** `POST /api/widgets/:name/answer`: what the person did in it. */
export const WidgetAnswer = z.object({ value: z.json() });

/** `PUT /api/widgets/:name/refresh`: the person's word on its command with this fingerprint. */
export const AllowRefresh = z.object({ on: z.boolean(), hash: z.string() });

/** What a page needs to know of widgets, beyond those its studios bring. */
export const WidgetState = z.object({
  own: z.array(OwnWidget),
  /** The surfaces someone arranged; any other is as it starts. */
  surfaces: Surfaces,
});

export type WidgetState = z.infer<typeof WidgetState>;

/** `PUT /api/surfaces`. Without a layout the surface goes back to how it starts. */
export const ArrangeSurface = z.object({
  surface: Surface,
  layout: z.array(Placed).max(60).optional(),
});

/** How a surface is before anyone arranged it; one not named here is empty. */
export const START_LAYOUTS: Readonly<Record<string, readonly Placed[]>> = {
  home: [
    { widget: "own/working", size: [8, 4] },
    { widget: "own/usage", size: [8, 5] },
    { widget: "own/projects", size: [4, 5] },
    { widget: "own/git-activity", size: [4, 3] },
    { widget: "own/pull-requests", size: [4, 4] },
    { widget: "own/issues", size: [4, 4] },
    { widget: "own/schedules", size: [4, 4] },
    { widget: "own/studios", size: [4, 4] },
  ],
};
