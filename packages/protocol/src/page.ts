// The web page an agent has open, as the person sees it beside the conversation: watched live, used, and pointed at.
import { z } from "zod";

export const PAGE_SIZES = ["desktop", "tablet", "phone"] as const;

const spot = z.number().finite().min(-100_000).max(100_000);
const at = { x: spot, y: spot };

/** `POST /api/conversations/:id/page`: what the person does with the page. */
export const PageAct = z.discriminatedUnion("do", [
  z.object({ do: z.literal("open"), url: z.string().min(1).max(4000) }),
  z.object({ do: z.enum(["back", "forward", "reload", "close"]) }),
  z.object({ do: z.literal("size"), size: z.enum(PAGE_SIZES) }),
  z.object({ do: z.literal("press"), ...at }),
  z.object({ do: z.literal("scroll"), ...at, by: spot }),
  z.object({ do: z.literal("type"), text: z.string().min(1).max(10_000) }),
  z.object({ do: z.literal("key"), key: z.string().max(20) }),
]);
export type PageAct = z.infer<typeof PageAct>;

/** `POST /api/conversations/:id/page/at`: what is at a point, or in an area; `keep` when the person picks it. */
export const PagePoint = z.object({
  ...at,
  width: spot.optional(),
  height: spot.optional(),
  keep: z.boolean().optional(),
});
export type PagePoint = z.infer<typeof PagePoint>;

export type PageBox = { x: number; y: number; width: number; height: number };

/** One thing on a page. */
export type PagePart = {
  label: string;
  box: PageBox;
  /** What an agent needs to find and understand it. Only when it was picked. */
  detail?: string;
};

export type PageState = {
  open: boolean;
  url: string;
  title: string;
  size: (typeof PAGE_SIZES)[number];
  width: number;
  height: number;
};

/** `GET /api/conversations/:id/page/live`. */
export type PageEvent =
  | { type: "state"; state: PageState }
  /** The page as it looks now, a JPEG in base64. */
  | { type: "frame"; data: string }
  | { type: "ping" };
