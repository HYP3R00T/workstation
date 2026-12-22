// Cards an agent shows in the chat with `show_card`: a table, a chart, a list to tick, buttons, or a page of its own.
import { z } from "zod";

export const CARD_TOOL = "show_card";

const title = z.string().trim().min(1).max(200);
const Choice = z.object({
  id: z.string().min(1).max(200),
  label: z.string().min(1).max(500),
  note: z.string().max(1000).optional(),
  checked: z.boolean().optional(),
});
const choices = z
  .array(Choice)
  .min(1)
  .max(100)
  .refine((items) => new Set(items.map(({ id }) => id)).size === items.length, {
    message: "Item ids must differ.",
  });

export const Card = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("table"),
    title,
    columns: z.array(z.string().max(200)).min(1).max(20),
    rows: z
      .array(z.array(z.union([z.string().max(2000), z.number()])).max(20))
      .max(500),
  }),
  z
    .object({
      kind: z.literal("chart"),
      title,
      chart: z.enum(["bar", "line"]).default("bar"),
      labels: z.array(z.string().max(100)).min(1).max(400),
      series: z
        .array(
          z.object({
            name: z.string().max(100),
            values: z.array(z.number().nullable()),
          }),
        )
        .min(1)
        .max(6),
      unit: z.string().max(20).optional(),
    })
    .refine(
      ({ labels, series }) =>
        series.every(({ values }) => values.length === labels.length),
      { message: "Every series needs one value for each label." },
    ),
  z.object({ kind: z.literal("checklist"), title, items: choices }),
  z.object({
    kind: z.literal("buttons"),
    title,
    items: choices.refine((items) => items.length <= 12, {
      message: "At most 12 buttons.",
    }),
  }),
  z.object({
    kind: z.literal("html"),
    title,
    html: z.string().min(1).max(200_000),
    height: z.number().int().min(80).max(900).default(320),
  }),
]);

export type Card = z.infer<typeof Card>;
export type CardOf<K extends Card["kind"]> = Extract<Card, { kind: K }>;

/** What the owner chose on a card, sent as a message of theirs. */
export const CardAnswer = z.object({
  /** The call that showed the card. */
  callId: z.string().max(500),
  title: z.string().max(200),
  chosen: z.array(z.string().max(200)).max(100),
});

export type CardAnswer = z.infer<typeof CardAnswer>;
