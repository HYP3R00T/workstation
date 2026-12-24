// `pnpm --filter @workstation/core test:live`: starts the tests with a real model, after showing what they may cost and a yes typed here. It
// needs a terminal, so nothing starts them by itself.
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { silentLogger } from "../src/logging/logger.ts";
import { createEchoProvider } from "../src/providers/echo.ts";
import { ProviderHost } from "../src/providers/host.ts";
import { REQUESTS } from "../src/testing/requests.ts";
import { WORK_TURNS } from "./work.ts";

/** Conversations in behaviour.live.ts and requests.live.ts, and those of work.live.ts by how many of them each takes. */
const TURNS = 5 + REQUESTS.filter(({ real }) => real).length + 1 + WORK_TURNS;
/** What one turn takes at most, as a rule: some eight calls, each with the whole prompt, and its answers. */
const TOKENS = { input: 120_000, output: 6_000 };

const model = process.env.WORKSTATION_LIVE_MODEL ?? "opencode/hy4-flash-free";
const slash = model.indexOf("/");
const provider = model.slice(0, slash);
const folder = await mkdtemp(join(tmpdir(), "ws-price-"));
const host = await ProviderHost.open({
  credentialsPath: join(folder, "credentials.json"),
  deviceIdPath: join(folder, "device"),
  ownPath: join(folder, "own.json"),
  builtin: [createEchoProvider()],
  log: silentLogger,
});
const price = host.models
  .getModels(provider)
  .find(({ id }) => id === model.slice(slash + 1))?.cost;
await rm(folder, { recursive: true, force: true });

const most =
  price === undefined
    ? undefined
    : (TURNS * (TOKENS.input * price.input + TOKENS.output * price.output)) /
      1e6;
console.log(
  `As much as ${TURNS} conversations with ${model}, in a throwaway Workstation.\n${
    most === undefined
      ? "Its price is not known here."
      : most === 0
        ? "It costs nothing; the provider may limit how fast it answers."
        : `An estimate of at most $${most.toFixed(2)}, at the price per token; past it, no new conversation starts. A subscription uses its allowance instead.`
  }\nFor another model: WORKSTATION_LIVE_MODEL=provider/model`,
);
if (!process.stdin.isTTY) {
  console.log("Not started: run it in a terminal, where it asks first.");
  process.exit(1);
}
const terminal = createInterface({
  input: process.stdin,
  output: process.stdout,
});
const answer = await terminal.question("Start? (y/N) ");
terminal.close();
if (!/^y(es)?$/i.test(answer.trim())) process.exit(0);
const here = fileURLToPath(new URL(".", import.meta.url));
const { status } = spawnSync(
  process.execPath,
  [
    "--test",
    "--test-concurrency=1",
    join(here, "behaviour.live.ts"),
    join(here, "requests.live.ts"),
    join(here, "work.live.ts"),
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      WORKSTATION_LIVE_YES: "1",
      ...(most === undefined
        ? {}
        : { WORKSTATION_LIVE_MOST: String(most / 3) }),
    },
  },
);
process.exit(status ?? 1);
