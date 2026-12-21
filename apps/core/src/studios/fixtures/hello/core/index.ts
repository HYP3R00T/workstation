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
  ctx.routes.post("/count", async () => {
    const count = (await ctx.storage.read("count", 0)) + 1;
    await ctx.storage.write("count", count);
    ctx.events.emit("counted", { count });
    return { count };
  });
  ctx.routes.post("/ask", async (request) => {
    const { key, text } = request.body as { key: string; text: string };
    return ctx.conversations.send(key, text, { title: `Asked about ${key}` });
  });
  ctx.routes.get("/conversations", () => ctx.conversations.list());
}
