import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { createLogger } from "../../base/logging/logger.ts";
import { CODE } from "../../base/storage/app.ts";
import { problemReport, withoutPrivate } from "./report.ts";

const who = { home: "/home/runner", user: "runner", computer: "teapot" };

test("a report holds no folder, address, name or key", () => {
  const key = `sk-${"a1".repeat(12)}`;
  for (const [text, clean] of [
    [
      "ENOENT: open '/home/runner/Projects/plans/a b.ts'",
      "ENOENT: open '[path]'",
    ],
    ["no ~/Workstation/notes.md", "no [path]"],
    [
      "fetch https://models.example.com/v1?k=1 failed",
      "fetch [address] failed",
    ],
    ["connect 192.168.1.20:8080", "connect [address]:8080"],
    ["connect 2001:db8::7 refused", "connect [address] refused"],
    ["teapot.example.ts.net is not there", "[address] is not there"],
    ["asked by mira@example.com on Teapot", "asked by [email] on [computer]"],
    ["runner has no rights", "[user] has no rights"],
    [`refused ${key}`, "refused [hidden]"],
  ] as const)
    assert.equal(withoutPrivate(text, who), clean);
});

test("a report keeps what helps: places in the code, times and versions", () => {
  const same =
    "at run (apps/core/src/core.ts:12:34) at 12:34:56, version 1.2.3, and/or";
  assert.equal(withoutPrivate(same, who), same);
  assert.equal(
    withoutPrivate(
      "at a (node_modules/.pnpm/@scope+kit@1.2.3_peer@4.5.6/node_modules/@scope/kit/dist/a.js:1:2)",
      who,
    ),
    "at a (node_modules/@scope/kit/dist/a.js:1:2)",
  );
  assert.equal(
    withoutPrivate(`at run (file://${CODE}apps/core/src/core.ts:1:2)`, who),
    "at run (apps/core/src/core.ts:1:2)",
  );
});

test("the last errors are in it, each once, and the form has the version and the system", async () => {
  const logs = await mkdtemp(join(tmpdir(), "ws-report-"));
  try {
    const log = createLogger({ dir: logs, console: false });
    log.info("started");
    for (let n = 0; n < 3; n++)
      log.error("request failed", { error: new TypeError("no shelf") });
    log.warn("the clock is late");
    log.close();
    const facts = {
      logs,
      about: { version: "0.2.0", commit: "abc1234", node: "26", pi: "1.11.0" },
      channel: "stable" as const,
      claude: undefined,
    };
    const { text, form } = problemReport(facts);
    assert.match(text, /^Workstation: 0\.2\.0, abc1234$/m);
    assert.match(text, /^Agents run on: pi 1\.11\.0$/m);
    assert.match(text, /^Protection: on$/m);
    assert.match(
      text,
      /warn: the clock is late\n.*error \(3 times\): request failed: no shelf\n {2}at /,
    );
    assert.doesNotMatch(text, /started/);
    const fields = new URL(form).searchParams;
    assert.equal(fields.get("version"), "0.2.0, abc1234");
    const template = await readFile(
      join(CODE, ".github/ISSUE_TEMPLATE", fields.get("template") ?? ""),
      "utf8",
    );
    for (const name of fields.keys())
      if (name !== "template")
        assert.match(template, new RegExp(`id: ${name}\n`));
    await writeFile(join(logs, "core.log"), "not a line of the log\n");
    const other = problemReport({
      ...facts,
      about: {
        ...facts.about,
        unfenced: { title: "Bubblewrap is missing", text: "Install it." },
      },
      claude: "2.1.0",
    });
    assert.match(
      other.text,
      /^Agents run on: pi [\d.]+, and Claude Code 2\.1\.0 is installed$/m,
    );
    assert.match(other.text, /^Protection: off\. Bubblewrap is missing/m);
    assert.match(other.text, /No errors in the log\./);
  } finally {
    await rm(logs, { recursive: true, force: true });
  }
});
