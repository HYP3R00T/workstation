// The web tools: a page read as text, search results parsed from DuckDuckGo's HTML, and a fetch from a local server,
// in parts.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { pageText, titleOf } from "./page-text.ts";
import { Blocked, parseResults, searchWeb } from "./search.ts";
import { webFetch } from "./tool.ts";

test("a page becomes readable text with its links", () => {
  const html = `<html><head><title>Docs &amp; more</title><style>p{}</style></head><body>
    <script>alert(1)</script><h1>Start</h1><p>Read the <a href="/guide">guide</a>&nbsp;first.</p>
    <ul><li>One</li><li>Two</li></ul></body></html>`;
  assert.equal(titleOf(html), "Docs & more");
  const text = pageText(html, "https://example.com/docs/");
  assert.match(text, /^# Start/m);
  assert.match(
    text,
    /Read the guide \(https:\/\/example\.com\/guide\) first\./,
  );
  assert.match(text, /^- One$/m);
  assert.doesNotMatch(text, /alert/);
});

test("search results come out with their real addresses", () => {
  const html = `
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.npmjs.com%2Fpackage%2Fnode-pty&amp;rut=x">node-pty - npm</a>
    <a class="result__snippet" href="x">Fork <b>pseudoterminals</b> in Node.</a>
    <a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad=1">An advert</a>
    <a class="result__a" href="https://github.com/microsoft/node-pty">GitHub</a>`;
  assert.deepEqual(parseResults(html), [
    {
      title: "node-pty - npm",
      url: "https://www.npmjs.com/package/node-pty",
      snippet: "Fork pseudoterminals in Node.",
    },
    {
      title: "GitHub",
      url: "https://github.com/microsoft/node-pty",
      snippet: "",
    },
  ]);
});

test("web_fetch reads a page in parts and refuses what is not http", async () => {
  const body = `<html><body><p>${"word ".repeat(400)}</p></body></html>`;
  const server = createServer((_, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const run = (args: Parameters<typeof webFetch.execute>[0]) =>
      webFetch.execute(
        args,
        {} as Parameters<typeof webFetch.execute>[1],
        {} as Parameters<typeof webFetch.execute>[2],
      ) as Promise<{ output: { text: string }[]; isError?: boolean }>;
    const first = await run({ url, maxChars: 500 });
    const out = first.output[0]?.text ?? "";
    assert.match(out, /^200 http:\/\/127\.0\.0\.1/);
    assert.match(out, /call again with start 500/);
    const rest = await run({ url, start: 500, maxChars: 5000 });
    assert.doesNotMatch(rest.output[0]?.text ?? "", /call again/);
    const refused = await run({ url: "file:///etc/passwd" });
    assert.equal(refused.isError, true);
  } finally {
    server.close();
  }
});

const result = { title: "A", url: "https://a.example/", snippet: "" };
const asked = {
  query: "x",
  count: 5,
  signal: AbortSignal.timeout(10_000),
};

test("search goes on to the next source, and says who blocked it", async () => {
  const sources = [
    { name: "Keyed", key: "KEY", search: async () => [] },
    {
      name: "First",
      search: async () => {
        throw new Blocked("it answered 429");
      },
    },
    { name: "Small", covers: "a little", search: async () => [result] },
  ];
  const found = await searchWeb(asked, {}, sources);
  assert.equal(found.by?.name, "Small");
  assert.deepEqual(found.results, [result]);
  assert.deepEqual(found.notes, ["First blocked the search: it answered 429."]);
  // A key makes its provider the first, and its empty answer counts.
  const keyed = await searchWeb(asked, { KEY: "k" }, sources);
  assert.equal(keyed.by?.name, "Keyed");
  assert.deepEqual(keyed.results, []);
});

test("with every source failing there is no answer, only the reasons", async () => {
  const found = await searchWeb(asked, {}, [
    { name: "Only", search: () => Promise.reject(new Error("no network")) },
  ]);
  assert.equal(found.by, undefined);
  assert.deepEqual(found.notes, ["Only did not work: no network."]);
});

test("a results page that asks for proof of a person counts as blocked", () => {
  assert.throws(
    () => parseResults("<div class='anomaly-modal'>"),
    (error) => error instanceof Blocked,
  );
  assert.deepEqual(parseResults("<div class='no-results'>"), []);
});
