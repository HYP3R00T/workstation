// Stands in for the owner's computer while the app is tried in an emulator (.github/workflows/android.yml): a Core on an
// empty folder that answers from the scripted model, with two projects, and an owner who allows each sign-in at once.
// Only for such a Core: nothing here can reach one that somebody uses.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 7431;
const at = `http://127.0.0.1:${PORT}`;
const home = mkdtempSync(join(tmpdir(), "workstation-try-"));
const core = spawn(
  process.execPath,
  [join(import.meta.dirname, "../../core/src/main.ts"), "--port", String(PORT)],
  {
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      HOME: home,
      WORKSTATION_HOME: join(home, "machine"),
      WORKSTATION_DATA: join(home, "data"),
      WORKSTATION_SCRIPTED: "1",
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => core.kill(signal));
core.on("exit", (code) => process.exit(code ?? 0));

const link = await new Promise((resolve) => {
  let said = "";
  core.stdout.on("data", (data) => {
    process.stdout.write(data);
    said += data;
    const found = /http:\S+\/login\?code=\S+/.exec(said)?.[0];
    if (found !== undefined) resolve(found);
  });
});

const signedIn = await fetch(link, { redirect: "manual" });
const cookie = signedIn.headers
  .getSetCookie()
  .map((one) => one.split(";")[0])
  .join("; ");
const key = randomBytes(32).toString("hex");
async function post(path, body) {
  const response = await fetch(at + path, {
    method: "POST",
    headers: {
      cookie,
      "x-workstation-page": key,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(`${path}: ${response.status} ${await response.text()}`);
}
await post("/api/session/page", { key });
for (const [name, icon] of [
  ["Website", "globe"],
  ["Phone app", "emoji:🚀"],
]) {
  const folder = join(home, name);
  mkdirSync(folder);
  await post("/api/projects", {
    name,
    icon,
    color: "blue",
    folders: [folder],
  });
}
console.log("ready");

const allowed = new Set();
const events = await fetch(`${at}/api/events?conversation=none`, {
  headers: { cookie },
});
let rest = "";
for await (const part of events.body.pipeThrough(new TextDecoderStream())) {
  const lines = (rest + part).split("\n");
  rest = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const event = JSON.parse(line.slice("data:".length));
    for (const { id, code } of event.asks ?? []) {
      if (allowed.has(id)) continue;
      allowed.add(id);
      // Long enough for the trial to find the number on the phone.
      setTimeout(async () => {
        await post(`/api/sign-in-asks/${id}/allow`, {});
        console.log(`allowed ${code}`);
      }, 15_000);
    }
  }
}
