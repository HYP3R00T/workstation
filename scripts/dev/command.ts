// What the desktop app of Workstation Dev has for the command `workstation`: it asks how Core is, and for a link that
// signs it in. The real command looks at Core's process, which it cannot from inside the fence, and would start the
// installed app's.
import { readFileSync } from "node:fs";
import { readJson } from "../../apps/core/src/storage/app.ts";
import { resolveHome } from "../../apps/core/src/storage/home.ts";
import { PROTOCOL_VERSION } from "../../packages/protocol/src/index.ts";

/** How long Core may take to start again after a change. */
const WAIT_MS = 5000;
const home = resolveHome();
const coreNow = () => readJson<{ url: string; page: string }>(home.running);
const answers = (url: string) =>
  fetch(url).then(
    () => true,
    () => false,
  );
const say = (about: object) => console.log(JSON.stringify(about));

async function answer(command: string | undefined): Promise<object> {
  // The window asks for this when Core does not run. It starts none, the installed one least of all: Dev's own starts
  // again by itself when its code was saved, or has ended with Dev.
  if (command === "start")
    for (const until = Date.now() + WAIT_MS; Date.now() < until; ) {
      const now = coreNow();
      if (now !== undefined && (await answers(now.url))) return {};
      await new Promise((done) => setTimeout(done, 200));
    }
  const core = coreNow();
  if (command === "status") {
    // The page is the live one, and not what Core has from the last build.
    const running = core !== undefined && (await answers(core.url));
    return {
      protocol: PROTOCOL_VERSION,
      core: { installed: "dev", running, url: core?.page },
      web: { on: true, url: core?.page },
      desktop: {},
      addresses: core === undefined ? [] : [core.page],
    };
  }
  if (command === "login" && core !== undefined) {
    const token = readFileSync(home.token, "utf8").trim();
    const link = await fetch(`${core.url}/api/login-links?for=desktop`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    if (link.ok) return { url: ((await link.json()) as { url: string }).url };
  }
  throw new Error(
    "Workstation Dev has ended. In its folder, run: mise run dev:desktop",
  );
}

try {
  say({ ok: true, ...(await answer(process.argv[2])) });
} catch (error) {
  say({ ok: false, error: error instanceof Error ? error.message : error });
}
