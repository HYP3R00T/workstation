import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf, parseLog, parseRefs, parseSearch } from "./git-home.ts";

test("parseLog reads each commit and its shortstat", () => {
  const text = [
    "@aaa 1700000000",
    "",
    " 3 files changed, 10 insertions(+), 2 deletions(-)",
    "@bbb 1700000100",
    "",
    " 1 file changed, 1 deletion(-)",
    "@ccc 1700000200",
  ].join("\n");
  assert.deepEqual(parseLog(text), [
    { hash: "aaa", at: 1700000000000, additions: 10, deletions: 2 },
    { hash: "bbb", at: 1700000100000, additions: 0, deletions: 1 },
    { hash: "ccc", at: 1700000200000, additions: 0, deletions: 0 },
  ]);
});

test("parseRefs sorts newest first and drops HEAD aliases", () => {
  const text = "main\t100\norigin/HEAD\t300\nfeature\t200\n";
  assert.deepEqual(
    parseRefs(text).map((ref) => ref.name),
    ["feature", "main"],
  );
});

test("parseSearch maps gh's JSON", () => {
  const text = JSON.stringify([
    {
      number: 7,
      title: "Fix it",
      repository: { nameWithOwner: "me/app" },
      url: "https://github.com/me/app/pull/7",
      updatedAt: "2026-01-02T03:04:05Z",
      isDraft: true,
    },
  ]);
  assert.deepEqual(parseSearch(text), [
    {
      number: 7,
      title: "Fix it",
      repository: "me/app",
      url: "https://github.com/me/app/pull/7",
      updatedAt: Date.parse("2026-01-02T03:04:05Z"),
      draft: true,
    },
  ]);
});

test("dayOf is the local calendar day", () => {
  assert.equal(dayOf(new Date(2026, 11, 5, 23, 30).getTime()), "2026-12-05");
});
