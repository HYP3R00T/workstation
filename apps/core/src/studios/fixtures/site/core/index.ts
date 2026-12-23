import type { StudioContext } from "@workstation/studio-api";
export default function activate(ctx: StudioContext) {
  ctx.db.migrate([
    "create table recipes (id integer primary key, title text not null, cooked integer not null default 0)",
  ]);
  ctx.routes.get("/api/recipes", () =>
    ctx.db.all("select * from recipes order by id"),
  );
  ctx.routes.post("/api/recipes", ({ body }) => {
    const title = String((body as { title?: string })?.title ?? "").trim();
    if (title === "")
      return { status: 400, body: { error: "Give it a name." } };
    return {
      status: 201,
      body: {
        id: ctx.db.run("insert into recipes (title) values (?)", title).id,
        title,
      },
    };
  });
  ctx.routes.patch("/api/recipes/:id", ({ params, body }) => {
    ctx.db.run(
      "update recipes set cooked = ? where id = ?",
      (body as { cooked: boolean }).cooked ? 1 : 0,
      params.id,
    );
    return { status: 204 };
  });
  ctx.routes.post("/api/ask", async ({ body }) => ({
    said: await ctx.models.ask(body as string),
  }));
  ctx.routes.post("/sound", async ({ body }) => {
    const sound = await ctx.models.speak(body as string);
    const { text } = await ctx.models.hear(sound, { language: "en" });
    return { type: sound.type, said: text };
  });
  ctx.routes.post("/api/decide", ({ body }) =>
    ctx.models.decide(body as string, {
      quick: {
        type: "bool",
        instructions: "Is it quick to make?",
        criteria: { true: "under half an hour", false: "longer" },
      },
    }),
  );
}
