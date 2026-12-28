// Runs one of the owner's Claude Code hooks, and passes on what it says without what it would put in place of a step's
// input or result: there the fence and the hiding of secrets are Core's (own-hooks.ts).
import { spawn } from "node:child_process";

const child = spawn("bash", ["-c", process.argv[2] ?? ""], {
  stdio: ["inherit", "pipe", "inherit"],
});
let said = "";
child.stdout.setEncoding("utf8");
child.stdout.on("data", (part) => {
  said += part;
});
child.on("error", () => process.exit(1));
child.on("close", (code) => {
  try {
    const answer = JSON.parse(said);
    const own = answer?.hookSpecificOutput;
    if (own !== null && typeof own === "object")
      for (const name of Object.keys(own))
        if (/^updated/.test(name)) delete own[name];
    said = JSON.stringify(answer);
  } catch {
    // Not JSON: it is shown as it is.
  }
  process.stdout.write(said, () => process.exit(code ?? 1));
});
