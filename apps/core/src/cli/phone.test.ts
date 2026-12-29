import assert from "node:assert/strict";
import { encode } from "uqr";
import { test } from "vitest";
import { qrLines } from "./phone.ts";

test("the code in the terminal holds every square, two rows in a line", () => {
  const text = `https://workstation.hyperoot.dev/connect#${"a".repeat(150)}`;
  const { data, size } = encode(text, { ecc: "L", border: 2 });
  const lines = qrLines(text).map((line) => [
    // biome-ignore lint/suspicious/noControlCharactersInRegex: it takes the colours out
    ...line.replace(/\x1b\[[\d;]*m/g, ""),
  ]);
  const rows = lines.flatMap((line) => [
    line.map((square) => "█▀".includes(square)),
    line.map((square) => "█▄".includes(square)),
  ]);
  assert.ok(lines.every((line) => line.length === size));
  assert.deepEqual(
    rows.slice(0, size),
    data.map((row) => row.map(Boolean)),
  );
});
