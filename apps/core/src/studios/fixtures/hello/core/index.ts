// The test studio's Core part: a tool, routes that keep a count in its storage, an event, and a conversation.
import type { StudioContext } from "@workstation/studio-api";
import { GREETING } from "./greeting.ts";

export default function activate(ctx: StudioContext) {
  ctx.tools.register<{ name: string }>({
    name: "greet",
    description: "Greets someone by name.",
    parameters: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
    run: (args) => `${GREETING}, ${args.name}!`,
  });
  ctx.routes.get("/count", async () => ({
    count: await ctx.storage.read("count", 0),
    greeting: GREETING,
  }));
  const add = async (by: number) => {
    const count = (await ctx.storage.read("count", 0)) + by;
    await ctx.storage.write("count", count);
    ctx.events.emit("counted", { count });
    return { count };
  };
  ctx.routes.post("/count", () => add(1));
  ctx.tools.register<{ by?: number }>({
    name: "add",
    label: "Count one more",
    description: "Adds to the count.",
    parameters: { type: "object", properties: { by: { type: "number" } } },
    returns: {
      type: "object",
      properties: { count: { type: "number" } },
      required: ["count"],
    },
    action: { icon: "plus" },
    run: async ({ by = 1 }, { conversationId }) => {
      if (by <= 0) throw new Error("It only counts up.");
      const { count } = await add(by);
      return {
        text: `${count}, by ${conversationId === undefined ? "the person" : "an agent"}`,
        data: { count },
      };
    },
  });
  ctx.db.migrate(["CREATE TABLE notes(id INTEGER PRIMARY KEY, text TEXT)"]);
  ctx.routes.get("/notes", () => ctx.db.all("SELECT text FROM notes"));
  ctx.routes.post("/notes", ({ body }) =>
    ctx.db.run(
      "INSERT INTO notes(text) VALUES (?)",
      (body as { text: string }).text,
    ),
  );
  ctx.routes.post("/ask", async (request) => {
    const { key, text } = request.body as { key: string; text: string };
    return ctx.conversations.send(key, text, { title: `Asked about ${key}` });
  });
  ctx.routes.get("/conversations", () => ctx.conversations.list());
}
