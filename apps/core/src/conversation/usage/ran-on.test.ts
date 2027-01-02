// Which account each part of an answer ran on: told by the provider, by Claude Code's own answers, or left open.
import assert from "node:assert/strict";
import type { Usage } from "@workstation/protocol";
import { test } from "vitest";
import type { EntryRecord } from "../../models/engine/durable.ts";
import { ranOn } from "./ran-on.ts";

const usage = (totalTokens: number) => ({ totalTokens }) as Usage;
const said = (
  id: number,
  tokens: number,
  account: string | undefined,
  model = "big",
) =>
  ({
    id,
    model: [
      {
        ...{ role: "assistant", provider: "claude-code", model, account },
        ...{ timestamp: id * 10, usage: { totalTokens: tokens } },
      },
    ],
  }) as unknown as EntryRecord;

test("pi's accounts are providers of their own", () => {
  assert.deepEqual(ranOn({ "openai-codex~2/gpt": usage(5) }, [], 0), {
    "openai-codex~2/gpt": { "openai-codex~2": 5 },
  });
});

test("one Claude account has all of an answer, its helpers' part too", () => {
  const models = {
    "claude-code/big": usage(90),
    "claude-code/small": usage(10),
  };
  assert.deepEqual(ranOn(models, [said(5, 90, "4"), said(1, 3, "")], 20), {
    "claude-code/big": { "claude-code#4": 90 },
    "claude-code/small": { "claude-code#4": 10 },
  });
  // The first account has no id of its own.
  assert.deepEqual(
    ranOn({ "claude-code/big": usage(1) }, [said(5, 1, "")], 0),
    { "claude-code/big": { "claude-code#": 1 } },
  );
});

test("accounts that took turns have their own part, and what nobody can tell stays open", () => {
  const entries = [said(3, 60, ""), said(4, 30, "4"), said(5, 0, "4", "small")];
  assert.deepEqual(
    ranOn(
      { "claude-code/big": usage(100), "claude-code/small": usage(8) },
      entries,
      0,
    ),
    {
      "claude-code/big": { "claude-code#": 60, "claude-code#4": 30, "": 10 },
      "claude-code/small": { "": 8 },
    },
  );
});

test("an answer that names no account is nobody's", () => {
  assert.deepEqual(
    ranOn({ "claude-code/big": usage(9) }, [said(3, 9, undefined)], 0),
    { "claude-code/big": { "": 9 } },
  );
});
