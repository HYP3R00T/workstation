// For safety/fence/left-behind.test.ts. As `outer` it starts itself inside a fence and ends; as `inner` it waits for that, makes
// a fence of its own and runs a program in it.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fenced, openFence } from "../safety/fence/fence.ts";

const [, self = "", as, out = "", maker] = process.argv;
await openFence();
if (as === "outer") {
  spawn(
    ...fenced(process.execPath, [self, "inner", out, String(process.pid)], {
      outlives: true,
      write: [dirname(out)],
    }),
    { detached: true, stdio: "ignore" },
  ).unref();
  // What the fence is made with goes with this program, so the fence has to be there first.
  while (!existsSync(`${out}.begun`))
    await new Promise((done) => setTimeout(done, 50));
} else {
  writeFileSync(`${out}.begun`, "");
  const there = () => {
    try {
      process.kill(Number(maker), 0);
      return true;
    } catch {
      return false;
    }
  };
  while (there()) await new Promise((done) => setTimeout(done, 50));
  let said: string;
  try {
    said = execFileSync(...fenced("echo", ["ran"]), { encoding: "utf8" });
  } catch (error) {
    said = String(error);
  }
  // Whole at once, for who waits for it.
  writeFileSync(`${out}.part`, said);
  renameSync(`${out}.part`, out);
}
