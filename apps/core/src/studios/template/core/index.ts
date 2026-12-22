// The Core part: it keeps the list in the studio's database, serves it to the screens, and lets the person and an agent
// add to it with the same code.
import type { StudioContext } from "@workstation/studio-api";
import { addItem, listItems, setDone, TABLES } from "./items.ts";

export default function activate(ctx: StudioContext) {
  ctx.db.migrate(TABLES);

  ctx.routes.get("/items", () => listItems(ctx.db));
  ctx.routes.post("/done", (request) => {
    const { id, done } = request.body as { id: number; done: boolean };
    setDone(ctx.db, id, done);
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
