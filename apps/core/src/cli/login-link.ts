// Prints a fresh one-time login link for the running Core. It reads Core's own note of where it runs and the owner token, which only
// the owner can read, and asks Core for a link.
import { readFile } from "node:fs/promises";
import { LoginLink } from "@workstation/protocol";
import type { Discovery } from "../core.ts";
import { resolveHome } from "../storage/home.ts";

const home = resolveHome();
let discovery: Discovery;
try {
  discovery = JSON.parse(await readFile(home.running, "utf8")) as Discovery;
} catch {
  console.error(
    "No running Core found. Start it with `mise run server` or `mise run start`.",
  );
  process.exit(1);
}
const token = (await readFile(home.token, "utf8")).trim();
const response = await fetch(`${discovery.url}/api/login-links`, {
  method: "POST",
  headers: { authorization: `Bearer ${token}` },
}).catch(() => undefined);
if (response === undefined || !response.ok) {
  console.error(
    `Core at ${discovery.url} did not answer${response ? ` (${response.status})` : ""}. Is it running?`,
  );
  process.exit(1);
}
const link = LoginLink.parse(await response.json());
console.log(`Open this one-time login link within 5 minutes:\n${link.url}`);
