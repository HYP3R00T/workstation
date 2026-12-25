import assert from "node:assert/strict";
import { test } from "vitest";
import { type Card, GAP, pack, type Spot, widthOn } from "./pack.ts";

const card = (id: string, width: number, height: number): Card => ({
  id,
  width,
  height,
});
const by = (spots: readonly Spot[], id: string) => {
  const spot = spots.find((item) => item.id === id);
  assert.ok(spot);
  return spot;
};
const apart = (spots: readonly Spot[]) => {
  for (const [at, a] of spots.entries())
    for (const b of spots.slice(at + 1))
      assert.ok(
        a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height + GAP <= b.y ||
          b.y + b.height + GAP <= a.y,
        `${a.id} and ${b.id} overlap`,
      );
};

test("cards stand close under each other, whatever their heights", () => {
  const spots = pack([
    card("usage", 8, 300),
    card("projects", 4, 160),
    card("git", 4, 200),
    card("pulls", 4, 100),
  ]);
  assert.deepEqual([by(spots, "git").x, by(spots, "git").y], [8, 160 + GAP]);
  assert.deepEqual([by(spots, "pulls").x, by(spots, "pulls").y], [0, 312]);
  apart(spots);
});

test("cards that nearly end together end on one line, and a chosen height stays", () => {
  const cards = [card("a", 6, 200), card("b", 6, 170), card("c", 12, 90)];
  assert.equal(by(pack(cards), "b").height, 200);
  const chosen = pack(
    cards.map((item) => ({ ...item, fixed: item.id === "b" })),
  );
  assert.equal(by(chosen, "b").height, 170);
  // One much lower is not blown up.
  assert.equal(by(pack([card("a", 6, 400), card("b", 6, 90)]), "b").height, 90);
});

test("a small card fills a gap a wide one left", () => {
  const spots = pack([
    card("a", 4, 100),
    card("wide", 12, 100),
    card("b", 4, 90),
  ]);
  assert.deepEqual([by(spots, "b").x, by(spots, "b").y], [4, 0]);
});

test("any mix of widths and heights is placed, each once and none over another", () => {
  // The same numbers in each run.
  let seed = 7;
  const next = (most: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % most;
  };
  for (let round = 0; round < 200; round += 1) {
    const cards = Array.from({ length: 1 + next(14) }, (_, at) => ({
      ...card(String(at), 3 + next(10), 76 + next(400)),
      fixed: next(4) === 0,
    }));
    const spots = pack(cards);
    assert.equal(spots.length, cards.length);
    apart(spots);
    for (const { x, width } of spots) assert.ok(x >= 0 && x + width <= 12);
    for (const { id, height, fixed } of cards) {
      const now = by(spots, id).height;
      assert.ok(fixed ? now === height : now >= height && now <= height + 60);
    }
  }
});

test("a narrower page has fewer columns", () => {
  assert.equal(widthOn(400, 4), 12);
  assert.deepEqual([widthOn(700, 4), widthOn(700, 8)], [6, 12]);
  assert.equal(widthOn(1200, 4), 4);
});
