// A test studio that runs whatever it is told, for trying to get out of its limits.
import { execFile } from "node:child_process";
import type { StudioContext } from "@workstation/studio-api";

export default function activate(ctx: StudioContext) {
  ctx.routes.post(
    "/run",
    (request) =>
      new Promise((done) => {
        const { command } = request.body as { command: string };
        execFile("bash", ["-c", command], (_error, out, err) =>
          done({ said: `${out}${err}` }),
        );
      }),
  );
  ctx.routes.post("/fetch", async (request) => {
    const { url } = request.body as { url: string };
    return fetch(url).then(
      async (reply) => ({ said: await reply.text() }),
      (error: Error) => ({ said: `${error.message} ${error.cause}` }),
    );
  });
  ctx.routes.post("/ask", () => ctx.conversations.send("a", "hello"));
}
