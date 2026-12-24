import assert from "node:assert/strict";
import { test } from "node:test";
import { Line } from "./wire.ts";

type Side = {
  double(value: number): number;
  wait(input: string, signal: AbortSignal): Promise<string>;
  fail(input: string): void;
};

/** Two ends of one line, with messages as JSON between them. */
function pair() {
  const ends: Line<Side>[] = [];
  const to = (other: number) => (message: unknown) =>
    void ends[other]?.take(JSON.parse(JSON.stringify(message)));
  const mine: Side = {
    double: (value) => value * 2,
    wait: (_input, signal) =>
      new Promise((done) => {
        signal.addEventListener("abort", () => done("given up"));
      }),
    fail: (input) => {
      throw new Error(input);
    },
  };
  ends.push(new Line<Side>(to(1), {}), new Line<Side>(to(0), mine));
  return ends[0] as Line<Side>;
}

test("a call is answered, fails with the other side's message, or is given up", async () => {
  const line = pair();
  assert.equal(await line.ask("double", 21), 42);
  await assert.rejects(line.ask("fail", "no good"), /no good/);
  const stop = new AbortController();
  const waiting = line.ask("wait", "", stop.signal);
  stop.abort();
  assert.equal(await waiting, "given up");
});

test("a closed line fails what still waits and what comes after", async () => {
  const line = pair();
  const waiting = line.ask("wait", "");
  line.close(new Error("it is gone"));
  await assert.rejects(waiting, /it is gone/);
  await assert.rejects(line.ask("double", 1), /it is gone/);
});
