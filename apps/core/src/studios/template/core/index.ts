// The Core part: it keeps the list, serves it to the screens, and lets an agent add to it.
import type { StudioContext } from "@workstation/studio-api";
import { addItem, type Item, setDone } from "./items.ts";

export default async function activate(ctx: StudioContext) {
  let items = await ctx.storage.read<Item[]>("items", []);
  const save = async (next: Item[]) => {
    items = next;
    await ctx.storage.write("items", items);
    ctx.events.emit("items", items);
    return items;
  };

  ctx.routes.get("/items", () => items);
  ctx.routes.post("/items", (request) =>
    save(addItem(items, (request.body as { text: string }).text)),
  );
  ctx.routes.post("/done", (request) => {
    const { id, done } = request.body as { id: number; done: boolean };
    return save(setDone(items, id, done));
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
    run: async ({ text }) => {
      const all = await save(addItem(items, text));
      return `Added. The list now has ${all.length}.`;
    },
  });
}
