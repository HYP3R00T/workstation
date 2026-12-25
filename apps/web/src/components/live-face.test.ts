import assert from "node:assert/strict";
import { test } from "vitest";
import { AVATAR_SEEDS } from "./Avatar.tsx";
import { type FaceMood, lookOf } from "./face-moods.ts";
import {
  drawFace,
  EYES,
  eyeOf,
  faceParts,
  SHAPES,
  withParts,
} from "./face-parts.ts";

const MOODS: FaceMood[] = [
  "calm",
  "attentive",
  "joy",
  "asleep",
  "peeking",
  "working",
  "asking",
  "pleased",
  "failed",
];

test("the parts of a face are those of its picture", () => {
  const chosen = AVATAR_SEEDS.flatMap((seed) =>
    Object.keys(SHAPES).flatMap((shape) =>
      Object.keys(EYES).map((eyes) => withParts(seed, { shape, eyes })),
    ),
  );
  for (const seed of [...AVATAR_SEEDS, "any other name", ...chosen])
    for (const shade of [undefined, "#223344"]) {
      const parts = faceParts(seed, shade);
      const picture = drawFace(seed, shade).toString();
      assert.equal(parts.eyes.length, 2, seed);
      for (const x of parts.eyes)
        assert.ok(picture.includes(`translate(${x}) `), `${seed}: eye at ${x}`);
      for (const part of [
        `eyes-${parts.eye}-`,
        `shape-${parts.shape}-`,
        `transform="${parts.eyesAt}"`,
        `rotate(${parts.rotate}, 50, 50)`,
        `fill="${parts.colors.body}"`,
        `"${parts.colors.ink}"`,
      ])
        assert.ok(picture.includes(part), `${seed}: ${part}`);
    }
});

test("every mood of every face has eyes the style can draw, and asleep looks like nothing else", () => {
  for (const seed of AVATAR_SEEDS) {
    const own = faceParts(seed, undefined).eye;
    const looks = MOODS.map((mood) => lookOf(mood, own));
    for (const kind of looks.flatMap((look) => look.eyes))
      assert.ok(kind === "shut" || eyeOf(kind).length > 0, `${seed}: ${kind}`);
    assert.equal(
      looks.filter((look) => look.eyes.every((eye) => eye === "shut")).length,
      1,
    );
    assert.notDeepEqual(lookOf("joy", own), lookOf("calm", own));
  }
});

test("choosing a part changes that part, keeps the rest, and the way back is the face it was", () => {
  for (const seed of AVATAR_SEEDS) {
    const own = faceParts(seed, undefined);
    assert.equal(withParts(seed, {}), seed);
    const other = withParts(seed, { eyes: "dots" });
    const { eye, ...rest } = faceParts(other, undefined);
    const { eye: ownEye, colors, ...ownRest } = own;
    assert.equal(eye, "dots");
    assert.equal(rest.colors.body, colors.body);
    assert.deepEqual(
      { ...rest, colors: undefined },
      { ...ownRest, colors: undefined },
    );
    const round = withParts(other, { shape: "circle" });
    assert.equal(faceParts(round, undefined).shape, "circle");
    assert.equal(withParts(round, { shape: own.shape, eyes: ownEye }), seed);
  }
  assert.equal(faceParts("a/b", undefined).eyes.length, 2);
});
