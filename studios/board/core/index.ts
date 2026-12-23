// The Core part: it keeps the board in the studio's database and serves it to the screens. The person's changes and an
// agent's are the same tools.
import type { StudioContext } from "@workstation/studio-api";
import {
  addCard,
  type Changes,
  changeCard,
  described,
  readBoard,
  removeCard,
  setColumn,
  TABLES,
} from "./cards.ts";

const card = {
  title: { type: "string" },
  notes: { type: "string", description: "Markdown." },
  column: { type: "string", description: "The column's title." },
  index: { type: "number", description: "Its place there, 0 at the top." },
  start: {
    type: "string",
    description:
      "A day, 2026-12-23, or a time, 2026-12-23T09:30, in the person's own time. Empty takes the date away.",
  },
  end: {
    type: "string",
    description: "The last day, or the time it ends, written as `start`.",
  },
};
const id = { type: "number", description: "The card's id." };

export default function activate(ctx: StudioContext) {
  ctx.db.migrate(TABLES);
  ctx.routes.get("/board", () => readBoard(ctx.db));
  ctx.offers.add<{ from?: string; to?: string } | undefined>("cards", (args) =>
    described(readBoard(ctx.db), args),
  );

  ctx.tools.register<{ from?: string; to?: string }>({
    name: "read",
    label: "Read the board",
    description:
      "Lists the board's columns and its cards, with their ids, dates and notes. What is in the last column is done.",
    parameters: {
      type: "object",
      properties: {
        from: {
          type: "string",
          description: "Only cards with a date from this day on.",
        },
        to: { type: "string", description: "And until this day." },
      },
    },
    run: (span) => {
      const board = readBoard(ctx.db);
      return JSON.stringify({
        columns: board.columns,
        cards: described(board, span),
      });
    },
  });

  ctx.tools.register<Changes>({
    name: "add_card",
    label: "Add a card",
    description:
      "Adds a card to the board, in the first column if none is named. One with a date shows in the calendar too.",
    parameters: { type: "object", properties: card, required: ["title"] },
    action: { icon: "plus", palette: false },
    run: (changes) => {
      const made = ctx.db.transaction(() => addCard(ctx.db, changes));
      return `Added card ${made.id}, ${made.title}.`;
    },
  });

  ctx.tools.register<Changes & { id: number }>({
    name: "change_card",
    label: "Change a card",
    description:
      "Changes what is given of a card, or moves it to another column, place or date.",
    parameters: {
      type: "object",
      properties: { id, ...card },
      required: ["id"],
    },
    action: { icon: "pencil", palette: false },
    run: ({ id, ...changes }) => {
      const made = ctx.db.transaction(() => changeCard(ctx.db, id, changes));
      return `Changed card ${made.id}, ${made.title}.`;
    },
  });

  ctx.tools.register<{ id: number }>({
    name: "remove_card",
    label: "Remove a card",
    description:
      "Takes a card off the board. One that is done goes to the last column instead.",
    parameters: { type: "object", properties: { id }, required: ["id"] },
    action: { icon: "trash-2", palette: false },
    run: ({ id }) => `Removed ${removeCard(ctx.db, id).title}.`,
  });

  ctx.tools.register<Parameters<typeof setColumn>[1]>({
    name: "set_column",
    label: "Change a column",
    description:
      "Adds a column to the board, or with an `id` renames it, moves it, or removes it when it is empty.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "number", description: "Left out for a new one." },
        title: { type: "string" },
        index: { type: "number", description: "Its place, 0 at the left." },
        remove: { type: "boolean" },
      },
    },
    action: { icon: "columns-3", palette: false },
    run: (wanted) => {
      ctx.db.transaction(() => setColumn(ctx.db, wanted));
      return "Done.";
    },
  });
}
