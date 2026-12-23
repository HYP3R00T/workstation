import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checked,
  dragged,
  ffmpegArgs,
  laid,
  lengthOf,
  secondsDone,
  sourceAt,
  split,
} from "./cut.ts";

const three = [
  { from: 0, to: 4 },
  { from: 6, to: 8 },
  { from: 9, to: 12 },
];

test("pieces lie one after the other, and a time of the result has its place in the version", () => {
  assert.deepEqual(laid(three), [
    { start: 0, end: 4 },
    { start: 4, end: 6 },
    { start: 6, end: 9 },
  ]);
  assert.equal(lengthOf(three), 9);
  assert.deepEqual(sourceAt(three, 5), { index: 1, at: 7 });
  assert.deepEqual(sourceAt(three, 4), { index: 1, at: 6 });
  assert.deepEqual(sourceAt(three, 99), { index: 2, at: 12 });
});

test("a piece is split where the playing is, but not into nothing", () => {
  assert.deepEqual(split(three, 5).slice(1, 3), [
    { from: 6, to: 7 },
    { from: 7, to: 8 },
  ]);
  assert.equal(split(three, 4.05).length, 3);
});

test("a dragged piece gets shorter, longer within the version, or another place", () => {
  assert.deepEqual(dragged(three, 1, { start: 5, end: 6 }, 12)[1], {
    from: 7,
    to: 8,
  });
  assert.deepEqual(dragged(three, 2, { start: 6, end: 30 }, 12)[2], {
    from: 9,
    to: 12,
  });
  assert.deepEqual(
    dragged(three, 0, { start: 6, end: 10 }, 12).map(({ from }) => from),
    [6, 9, 0],
  );
  assert.deepEqual(dragged(three, 0, { start: 0.2, end: 4.2 }, 12), three);
});

test("what was given is held to the version, and nothing at all is refused", () => {
  assert.deepEqual(
    checked(
      [
        { from: -1, to: 3 },
        { from: 5, to: 5.01 },
        { from: 9, to: 99 },
      ],
      10,
    ),
    [
      { from: 0, to: 3 },
      { from: 9, to: 10 },
    ],
  );
  assert.throws(() => checked([], 10), /at least one/);
});

test("ffmpeg is told each piece, with sound only when there is some", () => {
  const args = ffmpegArgs("/a.mp4", three.slice(0, 2), true, "/b.mp4");
  const filter = args[args.indexOf("-filter_complex") + 1] ?? "";
  assert.match(filter, /trim=start=6:end=8,setpts=PTS-STARTPTS\[v1\]/);
  assert.match(filter, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[v\]\[a\]$/);
  assert.doesNotMatch(
    ffmpegArgs("/a.mp4", three, false, "/b.mp4").join(" "),
    /atrim|aac/,
  );
  assert.equal(
    secondsDone("out_time_us=500000\nx=1\nout_time_us=1500000"),
    1.5,
  );
  assert.equal(secondsDone("frame=1"), undefined);
});
