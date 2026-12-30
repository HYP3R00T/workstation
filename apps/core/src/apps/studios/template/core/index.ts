// The Core part: it keeps the list in the studio's database, serves it to the screens, and lets an agent read and change
// it with the same code.
import type { StudioContext } from "@workstation/studio-api";
import { addItem, listItems, setDone, TABLES } from "./items.ts";

export default function activate(ctx: StudioContext) {
  ctx.db.migrate(TABLES);

  ctx.routes.get("/items", () => listItems(ctx.db));
  const done: Parameters<typeof ctx.routes.post>[1] = (request) => {
    const { id, done } = request.body as { id: number; done: boolean };
    setDone(ctx.db, id, done);
  };
  ctx.routes.post("/done", done);
  // What the person presses in the widget `open` comes here.
  ctx.routes.post("/widgets/open", done);

  // An agent has no eyes on the screen: without a tool that reads, it could not say what is on the list.
  ctx.tools.register({
    name: "list_items",
    label: "Read the list",
    description:
      "Gives every item on the list in this studio, with its number and whether it is ticked.",
    parameters: { type: "object", properties: {} },
    run: () => {
      const items = listItems(ctx.db);
      const lines = items.map(
        ({ id, text, done }) => `${id}. ${text}${done ? " (ticked)" : ""}`,
      );
      return {
        text: lines.join("\n") || "The list is empty.",
        data: items,
      };
    },
  });

  ctx.tools.register<{ id: number; done: boolean }>({
    name: "tick_item",
    label: "Tick an item",
    description: "Ticks an item on the list in this studio, or unticks it.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Its number, from list_items." },
        done: { type: "boolean", description: "False takes the tick off." },
      },
      required: ["id", "done"],
    },
    run: ({ id, done }) => {
      setDone(ctx.db, id, done);
      return done ? "Ticked." : "No longer ticked.";
    },
  });

  ctx.tools.register<{ text: string }>({
    name: "add_item",
    label: "Add an item",
    description: "Adds an item to the list the person sees in this studio.",
    parameters: {
      type: "object",
      properties: { text: { type: "string", description: "The item." } },
      required: ["text"],
    },
    action: { icon: "plus" },
    run: ({ text }) => {
      addItem(ctx.db, text);
      return `Added. The list now has ${listItems(ctx.db).length}.`;
    },
  });
}
