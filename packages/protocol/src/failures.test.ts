import assert from "node:assert/strict";
import { test } from "node:test";
import { failureOf, failureWords, resetNote } from "./failures.ts";

test("providers' errors, by what a person can do about them", () => {
  const cases: [string, string][] = [
    ["prompt is too long: 210000 tokens > 200000 maximum", "too-long"],
    ['400 {"message":"exceeds the context window"}', "too-long"],
    ["Your credit balance is too low to access the API", "credit"],
    ["429 insufficient_quota: check your plan and billing details", "credit"],
    ["You have hit your ChatGPT usage limit (plus plan).", "limit"],
    ["429 quota exceeded for this month", "limit"],
    ['401 {"type":"authentication_error","message":"bad"}', "sign-in"],
    ["OAuth token refresh failed: invalid_grant", "sign-in"],
    ["The API key has expired", "sign-in"],
    ["403 Forbidden", "sign-in"],
    ["404 model: some-model not found", "model"],
    ["429 Resource exhausted. Please try again later.", "busy"],
    ['529 {"type":"overloaded_error"}', "busy"],
    ["TypeError: fetch failed", "network"],
    ["getaddrinfo ENOTFOUND api.example.com", "network"],
    ["Request timed out.", "network"],
    ["503 Service Unavailable", "server"],
    ['400: {"message":"Provider returned error"}', "server"],
    ["Request req_401ab500 was cut", "unknown"],
    ["It wrote 429,000 letters", "unknown"],
  ];
  for (const [text, kind] of cases)
    assert.equal(failureOf(text).kind, kind, text);
});

test("an unknown error keeps the provider's own words", () => {
  assert.equal(
    failureWords('400 {"error":{"message":"Field \\"x\\" is odd."}}'),
    'Field "x" is odd',
  );
  assert.equal(failureWords("Strange thing\nmore detail"), "Strange thing");
  assert.equal(failureWords(""), "Unknown error");
  assert.equal(failureWords("y".repeat(500)).length, 160);
});

test("a limit says when it resets, while that is still to come", () => {
  const now = new Date(2026, 11, 14, 10, 0).getTime();
  const at = (hours: number) =>
    failureWords(`usage limit ${resetNote(now + hours * 3_600_000)}`, now);
  assert.match(at(2), /It resets at 12:00/);
  assert.match(at(30), /It resets on Tuesday at /);
  assert.match(at(-1), /Wait for it to reset/);
});
