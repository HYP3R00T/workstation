// A test studio that does what a broken one would: throws where nothing catches it, never pauses, leaves programs.
import { spawn } from "node:child_process";
import type { StudioContext } from "@workstation/studio-api";

export default async function activate(ctx: StudioContext) {
  const starts = (await ctx.storage.read<number[]>("starts", [])).concat(
    Date.now(),
  );
  await ctx.storage.write("starts", starts);
  const crash = () =>
    setTimeout(() => {
      throw new Error("boom in a timer");
    }, 5);
  if (await ctx.storage.read("always", false)) crash();

  ctx.routes.get("/state", () => ({
    starts,
    folders: ctx.project.folders,
  }));
  ctx.routes.post("/crash", async (request) => {
    const { always } = request.body as { always: boolean };
    await ctx.storage.write("always", always);
    crash();
  });
  ctx.routes.post("/loop", () => {
    for (;;);
  });
  ctx.routes.post("/program", () => {
    spawn("sleep", ["600"], { stdio: "ignore" });
  });
  ctx.routes.post("/fill", async () => {
    const kept: Buffer[] = [];
    for (let mb = 0; mb < 600; mb += 10) {
      kept.push(Buffer.alloc(10 * 1024 ** 2, 1));
      await new Promise((done) => setTimeout(done, 1));
    }
    return kept.length;
  });
  ctx.jobs.register<{ hold?: number; crash?: boolean }, number>({
    name: "count",
    label: "Count",
    run: async ({ hold, crash: crashes }, job) => {
      if (crashes) crash();
      const from = job.saved ?? 0;
      for (let at = from; at < 4; at++) {
        job.progress(at / 4, `At ${at}`);
        // Held once: after a restart it goes on.
        if (crashes || (at === hold && from !== hold))
          await new Promise((_, reject) =>
            job.signal.addEventListener("abort", () =>
              reject(job.signal.reason),
            ),
          );
        await job.save(at + 1 === hold ? hold : at + 1);
      }
      return `From ${from} to 4`;
    },
  });
  ctx.routes.post("/count", ({ body }) => ctx.jobs.start("count", body));
  ctx.routes.get("/leave", () => process.exit(3));
  ctx.onStop(() => ctx.storage.write("stopped", true));
}
