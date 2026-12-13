import assert from "node:assert/strict";
import { test } from "node:test";
import { builtinModels } from "../engine/ai-providers.ts";
import { KEY_PAGES, keyPageOf, WITHOUT_KEY_PAGE } from "./key-links.ts";

const LEFT_OUT = new Set(["amazon-bedrock", "google-vertex"]);

test("every API-key provider has a key page or is listed as having none", () => {
  const ids = builtinModels({} as never)
    .getProviders()
    .filter((p) => p.auth.apiKey?.login !== undefined && !LEFT_OUT.has(p.id))
    .map((p) => p.id);
  const missing = ids.filter(
    (id) => keyPageOf(id) === undefined && !WITHOUT_KEY_PAGE.includes(id),
  );
  assert.deepEqual(missing, []);
});

test("no provider is both linked and listed as without a link", () => {
  for (const id of WITHOUT_KEY_PAGE) assert.equal(keyPageOf(id), undefined);
});

test("every key page is an https URL", () => {
  for (const [id, url] of Object.entries(KEY_PAGES)) {
    assert.equal(new URL(url).protocol, "https:", id);
  }
});
