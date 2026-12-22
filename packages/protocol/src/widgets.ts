// Widgets: the cards of Home and of a project's page. The app's own, those a studio brings and those an agent wrote are
// told of and drawn in the same way. The design is docs/designs/widgets.md.
import { z } from "zod";

/** Its width in twelfths of the page and its height in rows. */
export const WidgetSize = z.tuple([
  z.number().int().min(2).max(12),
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
