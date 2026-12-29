// A running session, with the stand-in for Claude Code (testing/fake-claude.ts) and no Core around it.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "vitest";
import type { Logger } from "../../../base/logging/logger.ts";
import { Door } from "./door.ts";
import type { Guard } from "./guard.ts";
import type { Start } from "./launch.ts";
import { SavedSessions } from "./saved.ts";
import { Session } from "./session.ts";

const FAKE = join(import.meta.dirname, "../../../testing/fake-claude.ts");

test("a step Claude Code refuses while Workstation still prepares it ends with that refusal", async () => {
  const folder = mkdtempSync(join(tmpdir(), "ws-session-"));
  const account = join(folder, "account");
  mkdirSync(account);
  const door = await Door.open();
  const store = new SavedSessions(folder);
  const input = { command: "ls" };
  let step = "";
  const guard = {
    prepare: async () => {
      // Until the refusal is there.
      while (session.resultOf(step) === undefined) await sleep(5);
      return input;
    },
    mask: (text: string) => text,
    remark: () => undefined,
    rare: () => false,
  } as unknown as Guard;
  const session: Session = new Session(
    door,
    store,
    store.fresh("one"),
    {
      command: FAKE,
      env: { ...process.env, CLAUDE_CONFIG_DIR: account },
      cwd: folder,
      model: "claude-sonnet-5-6",
      // No Bash, so the call of it is refused at once.
      tools: [],
      helpers: new Set(),
      agents: { agents: {} },
      instructions: "",
      anew: false,
      summaries: { automatic: true },
      hooks: {},
      services: { never: [] },
      plugins: [],
      withheld: [],
      known: [],
      projectServers: {},
    } as unknown as Start,
    guard,
    { debug: () => {}, warn: () => {} } as unknown as Logger,
  );
  try {
    const { promise: called, resolve } = Promise.withResolvers<void>();
    session.listen((said) => {
      const block = said.event?.content_block as
        | { type: string; id: string }
        | undefined;
      if (block?.type !== "tool_use") return;
      step = block.id;
      session.announce(step, { tool: "Bash", input, own: false });
      resolve();
    });
    session.tell([{ type: "text", text: 'NAT Bash {"command":"ls"}' }]);
    await called;
    const came = await Promise.race([
      session.run(step, input, () => {}),
      sleep(5000, "stuck"),
    ]);
    assert.deepEqual(came, {
      content: "No such tool available: Bash",
      isError: true,
    });
  } finally {
    session.stop();
    door.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
