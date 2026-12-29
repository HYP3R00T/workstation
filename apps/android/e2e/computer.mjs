// Stands in for the owner's computer while the app is tried in an emulator (.github/workflows/android.yml): a Core on an
// empty folder that answers from the scripted model, with two projects and a studio, and an owner who allows each
// sign-in at once. It also does what the trial asks at DESK (flow.yaml): makes codes, and opens and closes the ways in.
// Only for such a Core: nothing here can reach one that somebody uses.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = 7431;
const DESK = 7430;
/** So long the app has to find its way after a change. */
const SETTLES = 5000;
const at = `http://127.0.0.1:${PORT}`;
const home = mkdtempSync(join(tmpdir(), "workstation-try-"));
cpSync(
  join(import.meta.dirname, "../../core/src/apps/studios/template"),
  join(home, "data/studio/my-studio"),
  { recursive: true },
);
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
async function send(method, path, body) {
  const response = await fetch(at + path, {
    method,
    headers: {
      cookie,
      "x-workstation-page": key,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok)
    throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json().catch(() => undefined);
}
const post = (path, body) => send("POST", path, body);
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
await send("PUT", "/api/studios/my-studio", { enabled: true });
const { revision } = await send("GET", "/api/preferences");
await send("PATCH", "/api/preferences", {
  revision,
  set: { "onboarding.done": true },
});
await send("PUT", "/api/connect/home", { on: true });

const usb = `tcp:${PORT}`;
/** The code as a link that opens the app: no website is asked, as it would be about the usual one. */
const codeLink = async () => {
  const { url } = await post("/api/connect/code", {});
  return url.replace(/^[^#]+/, "workstation://connect");
};
const does = {
  "/link": codeLink,
  // From somebody else, who does not have the computer's key.
  "/wrong": async () =>
    (await codeLink()).replace(/&p=[^&]+/, `&p=${"A".repeat(43)}`),
  "/home/on": () => send("PUT", "/api/connect/home", { on: true }),
  "/home/off": async () => {
    await send("PUT", "/api/connect/home", { on: false });
    await sleep(SETTLES);
  },
  // The address the emulator reaches by its cable stands in for Tailscale.
  "/usb/on": () => execFileSync("adb", ["reverse", usb, usb]),
  "/usb/off": async () => {
    await sleep(SETTLES);
    execFileSync("adb", ["reverse", "--remove", usb]);
  },
};
createServer(async (req, res) => {
  try {
    const said = await does[req.url]();
    console.log(`did ${req.url}`);
    res.end(typeof said === "string" ? said : "done");
  } catch (error) {
    console.log(`could not ${req.url}: ${error}`);
    res.writeHead(500).end(String(error));
  }
}).listen(DESK, "127.0.0.1");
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
      // Long enough for a picture of the number on the phone.
      setTimeout(async () => {
        await post(`/api/sign-in-asks/${id}/allow`, {});
        console.log(`allowed ${code}`);
      }, 8000);
    }
  }
}
