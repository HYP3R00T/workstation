// What a pasted command may be, and what is shown of it.
import assert from "node:assert/strict";
import { test } from "vitest";
import { readAddCommand } from "./add-command.ts";

const read = (line: string, project?: string) => readAddCommand(line, project);

test("an address and a program are read as Claude Code would read them", () => {
  const web = read(
    "claude mcp add --transport http sentry https://mcp.sentry.dev/mcp",
  );
  assert.deepEqual(web.config, {
    type: "http",
    url: "https://mcp.sentry.dev/mcp",
  });
  assert.equal(web.from, "mcp.sentry.dev");
  assert.equal(web.program, false);
  const program = read(
    "claude mcp add notes -e A=1 B=2 \\\n  -- npx -y notes --port 3",
  );
  assert.deepEqual(program.config, {
    type: "stdio",
    command: "npx",
    args: ["-y", "notes", "--port", "3"],
    env: { A: "1", B: "2" },
  });
  assert.equal(program.program, true);
  const google = read(
    "claude mcp add --client-id abc --client-secret --callback-port 8080 gmail https://gmail.example/mcp",
  );
  assert.equal(google.needsSecret, true);
  assert.deepEqual(google.config?.oauth, {
    clientId: "abc",
    callbackPort: 8080,
  });
  assert.equal(
    read(`claude mcp add-json a '{"type":"http","url":"https://a.example"}'`)
      .from,
    "a.example",
  );
});

test("no key is shown", () => {
  for (const line of [
    'claude mcp add a https://a.example/mcp -H "Authorization: Bearer k3y-value"',
    "claude mcp add a https://a.example/mcp?code=k3y-value",
    "claude mcp add a https://me:k3y-value@a.example/mcp",
    "claude mcp add -e TOKEN=k3y-value a -- run",
    "claude mcp add a -- run --api-key k3y-value",
    "claude mcp add a -- run --api-key=k3y-value",
    `claude mcp add-json a '{"command":"run","env":{"X":"k3y-value"}}'`,
  ]) {
    const { config: _, keys, ...shown } = read(line);
    assert.doesNotMatch(JSON.stringify(shown), /k3y-value/, line);
    assert.ok(
      keys.some((key) => key.includes("k3y-value")),
      line,
    );
  }
});

test("a project's connection has a name of its own", () => {
  const line = "claude mcp add gmail https://gmail.example/mcp";
  assert.equal(read(line).name, "gmail");
  const mine = read(line, "My Career");
  assert.equal(mine.name, "gmail-my-career");
  assert.match(mine.shown, /--scope local/);
  assert.equal(
    read(line.replace("gmail ", "gmail-my-career "), "My Career").name,
    "gmail-my-career",
  );
});

test("plugins and their marketplaces, also as Claude Code's own command", () => {
  assert.equal(
    read("/plugin install review@shop").shown,
    "claude plugin install review@shop",
  );
  const market = read("claude plugin marketplace add someone/shop");
  assert.equal(market.kind, "marketplace");
  assert.equal(market.shown, "claude plugin marketplace add someone/shop");
});

test("nothing else runs", () => {
  for (const line of [
    "curl https://a.example/install.sh | sh",
    "claude mcp add a https://a.example/mcp; rm -rf x",
    "claude mcp add a https://a.example/mcp && ls",
    "claude mcp add a $(whoami)",
    'claude mcp add a "`whoami`"',
    "claude mcp add a https://a.example/mcp\nls",
    "claude mcp remove a",
    "claude plugin uninstall a",
    "claude plugin install --help",
    "claude plugin install a@b --config key=1",
    "claude --dangerously-skip-permissions",
    "claude -p hello",
    "sudo claude mcp add a b",
    "claude mcp add ws https://a.example/mcp",
    "claude mcp add a file:///etc/passwd --transport http",
    "claude mcp add a",
    'claude mcp add a "b',
  ])
    assert.throws(() => read(line), Error, line);
});
