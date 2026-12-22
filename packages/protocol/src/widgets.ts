// Widgets: the cards of Home and of a project's page. The app's own, those a studio brings and those an agent wrote are
// told of and drawn in the same way. The design is docs/designs/widgets.md.
import { z } from "zod";

/** Its width in twelfths of the page and its height in rows. */
export const WidgetSize = z.tuple([
  z.number().int().min(3).max(12),
  z.number().int().min(1).max(12),
]);

export type WidgetSize = z.infer<typeof WidgetSize>;

export const WidgetInfo = z.object({
  /** Where it is from and its name there: `app/usage`, `git/pulls`. */
  id: z.string(),
  title: z.string(),
  /** The name of a Lucide icon, such as `git-branch`. */
  icon: z.string().optional(),
  /** Its size where nobody chose one. */
  size: WidgetSize,
  /** The name of the studio that brought it. */
  studio: z.string().optional(),
});

export type WidgetInfo = z.infer<typeof WidgetInfo>;

export const WIDGET_SIZE: WidgetSize = [4, 3];

/** The app's own widgets. The web app draws them (features/home/app-widgets.tsx). */
export const APP_WIDGETS: readonly WidgetInfo[] = [
  { id: "app/working", title: "Working now", icon: "loader", size: [6, 4] },
  { id: "app/usage", title: "Usage", icon: "activity", size: [6, 2] },
  { id: "app/projects", title: "Projects", icon: "folder", size: [6, 2] },
  { id: "app/studios", title: "Studios", icon: "layout-grid", size: [6, 3] },
  { id: "app/schedules", title: "Coming up", icon: "clock", size: [6, 3] },
  {
    id: "app/results",
    title: "Latest results",
    icon: "message-square",
    size: [12, 5],
  },
];

/** A page that widgets sit on: Home, or a project's page. */
export const Surface = z
  .string()
  .regex(/^(home|project:[\w-]+)$/, "home, or project: and the project's ID");

export type Surface = z.infer<typeof Surface>;

/** One widget where it sits. They flow in order, left to right and down, each taking its size. */
export const Placed = z.object({
  widget: z.string().min(1).max(100),
  size: WidgetSize,
});

export type Placed = z.infer<typeof Placed>;

export const Surfaces = z.record(Surface, z.array(Placed).max(60));

export type Surfaces = z.infer<typeof Surfaces>;

/** What a page needs to know of widgets, beyond those its studios bring. */
export const WidgetState = z.object({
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
    { widget: "app/working", size: [6, 4] },
    { widget: "app/usage", size: [6, 2] },
    { widget: "app/projects", size: [6, 2] },
    { widget: "git/activity", size: [4, 3] },
    { widget: "git/pulls", size: [4, 3] },
    { widget: "git/issues", size: [4, 3] },
    { widget: "app/studios", size: [6, 3] },
    { widget: "app/schedules", size: [6, 3] },
  ],
};
