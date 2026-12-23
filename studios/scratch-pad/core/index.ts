// The Core part: it keeps the pad in the studio's database and serves it to the screens. The person's changes and an
// agent's are the same tools.
import { randomUUID } from "node:crypto";
import type { StudioContext } from "@workstation/studio-api";
import {
  type Change,
  changePad,
  described,
  laidOut,
  listItems,
  TABLES,
} from "./pad.ts";

const newId = () => randomUUID().slice(0, 8);

export default function activate(ctx: StudioContext) {
  ctx.db.migrate(TABLES);
  ctx.routes.get("/items", () => listItems(ctx.db));

  ctx.tools.register({
    name: "read",
    label: "Read the pad",
    description:
      "Lists what is on the scratch pad, from the lowest to the top one: notes, boxes, ellipses, arrows (`w` and `h` go from start to tip) and drawings, which only `studio_screen` shows.",
    parameters: { type: "object", properties: {} },
    run: () => JSON.stringify(described(listItems(ctx.db))),
  });

  ctx.tools.register<{ texts: string[]; color?: number }>({
    name: "add_notes",
    label: "Add notes",
    description:
      "Puts one or more notes on the scratch pad, below all that is there.",
    parameters: {
      type: "object",
      properties: {
        texts: {
          type: "array",
          items: { type: "string" },
          description: "One for each note, a few words.",
        },
        color: {
          type: "number",
          description:
            "1 blue, 2 orange, 3 teal, 4 yellow, 5 pink, 6 green; grey without.",
        },
      },
      required: ["texts"],
    },
    action: { icon: "sticky-note", palette: false },
    run: ({ texts, color }) => {
      const put = laidOut(listItems(ctx.db), texts, color, newId);
      if (put.length === 0) throw new Error("Write something first.");
      ctx.db.transaction(() => changePad(ctx.db, { put, remove: [] }));
      return `Added ${put.map(({ id }) => id).join(", ")}.`;
    },
  });

  ctx.tools.register<Partial<Change>>({
    name: "change",
    label: "Change the pad",
    description:
      "Adds things to the scratch pad, changes them or takes them off. `put` holds each whole thing, with the id of the one it replaces or a new id: { id, kind: note | box | ellipse | arrow, x, y, w, h, text, color } or { id, kind: stroke, points: [x, y, x, y, …], color }. A note is about 180 by 120. Look at the result with `studio_screen`.",
    parameters: {
      type: "object",
      properties: {
        put: { type: "array", items: { type: "object" } },
        remove: {
          type: "array",
          items: { type: "string" },
          description: "Their ids.",
        },
      },
    },
    action: { icon: "pencil", palette: false },
    run: ({ put = [], remove = [] }) => {
      ctx.db.transaction(() => changePad(ctx.db, { put, remove }));
      return "Done.";
    },
  });
}
