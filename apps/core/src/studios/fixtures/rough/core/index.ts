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
    pid: process.pid,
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
  ctx.routes.post("/program", () => ({
    pid: spawn("sleep", ["600"], { stdio: "ignore" }).pid,
  }));
  ctx.routes.get("/leave", () => process.exit(3));
  ctx.onStop(() => ctx.storage.write("stopped", true));
}
