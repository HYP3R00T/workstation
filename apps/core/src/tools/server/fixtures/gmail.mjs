// Stands in for Gmail's MCP server: answers with the threads in mail.json of its folder, and notes what it was asked.
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const answers = {
  initialize: ({ protocolVersion }) => ({
    protocolVersion,
    capabilities: { tools: {} },
    serverInfo: { name: "gmail", version: "1" },
  }),
  "tools/list": () => ({
    tools: [{ name: "search_threads", inputSchema: { type: "object" } }],
  }),
  "tools/call": ({ arguments: given }) => {
    appendFileSync("asked.jsonl", `${JSON.stringify(given)}\n`);
    const text = readFileSync("mail.json", "utf8");
    return {
      content: [{ type: "text", text }],
      isError: text.startsWith("No"),
    };
  },
};

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  const result = answers[method]?.(params);
  if (id !== undefined && result !== undefined)
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
});
