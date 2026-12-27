import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
  closeHold,
  endedByLinux,
  held,
  holdTo,
  isHeld,
  openHold,
  usedBy,
} from "./hold.ts";

const MB = 1024 ** 2;
/** Fills so many megabytes, says so, and ends. */
const fill = (mb: number) => [
  "-e",
  `const a=[];for(let i=0;i<${mb};i+=10)a.push(Buffer.alloc(10*${MB},1));console.log("filled")`,
];

const ends = (
  [program, args]: [string, string[]],
  env: NodeJS.ProcessEnv = process.env,
) =>
  new Promise<{ code: number | string | null; out: string }>((done) => {
    execFile(program, args, { env, timeout: 20_000 }, (error, stdout) =>
      done({ code: error === null ? 0 : (error.code ?? null), out: stdout }),
    );
  });

let root: string;
let why: string | undefined;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "hold-"));
  why = await openHold(root);
  // Whatever a test does wrong, it ends here.
  await holdTo("all", { memory: 300 * MB });
});

afterAll(async () => {
  await closeHold();
  await rm(root, { recursive: true, force: true });
});

test("without a group a program runs as it is", async (context) => {
  if (why === undefined) context.skip();
  expect(isHeld()).toBe(false);
  expect(held(["a", ["b"]], {}, { memory: 1 })).toEqual(["a", ["b"]]);
  expect(endedByLinux()).toBe(0);
});

test("a program past its own limit ends, and is counted", {
  tags: ["fills-memory"],
}, async (context) => {
  if (why !== undefined) context.skip();
  const before = endedByLinux();
  const wild = await ends(
    held([process.execPath, fill(250)], {}, { memory: 150 * MB }),
  );
  expect(wild.out).toBe("");
  expect(wild.code).not.toBe(0);
  expect(endedByLinux()).toBe(before + 1);
  const calm = await ends(
    held([process.execPath, fill(20)], {}, { memory: 150 * MB }),
  );
  expect(calm).toEqual({ code: 0, out: "filled\n" });
});

test("together they are held too, and a shell outlives the command that ran wild", {
  tags: ["fills-memory"],
}, async (context) => {
  if (why !== undefined) context.skip();
  const [node, args] = [process.execPath, fill(600)];
  const { out } = await ends(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: it is for the shell.
    held(["sh", ["-c", `"$0" "$@"; echo "ended with $?"`, node, ...args]]),
  );
  expect(out).toBe("ended with 137\n");
});

test("it starts in an environment that has nothing", async (context) => {
  if (why !== undefined) context.skip();
  const { code } = await ends(held([process.execPath, fill(10)]), {});
  expect(code).toBe(0);
  expect(usedBy("all")).toBeTypeOf("number");
});

test("a project has less of its own, which can be changed while it runs", {
  tags: ["fills-memory"],
}, async (context) => {
  if (why !== undefined) context.skip();
  const mine = { project: "p1" };
  await holdTo("project:p1", { memory: 120 * MB });
  const wild = await ends(held([process.execPath, fill(200)], mine));
  expect(wild.code).not.toBe(0);
  // Another project is not held to it.
  const other = await ends(
    held([process.execPath, fill(200)], { project: "p2" }),
  );
  expect(other.code).toBe(0);
  await holdTo("project:p1", {});
  expect((await ends(held([process.execPath, fill(200)], mine))).code).toBe(0);
});

test("a studio's own limit reaches the one that runs", {
  tags: ["fills-memory"],
}, async (context) => {
  if (why !== undefined) context.skip();
  const running = ends(
    held(
      ["sh", ["-c", `sleep 2; exec "$0" "$@"`, process.execPath, ...fill(200)]],
      { project: "p1", studio: "s1" },
      { memory: 280 * MB, threads: 2 },
    ),
  );
  await vi.waitFor(() => expect(usedBy("studio:s1")).toBeGreaterThan(0), 5000);
  expect(usedBy("project:p1")).toBeGreaterThan(0);
  await holdTo("studio:s1", { memory: 100 * MB, threads: 1 });
  expect((await running).code).not.toBe(0);
});

test("a command runs as it was written, also where it names variables", async (context) => {
  if (why !== undefined) context.skip();
  const { out } = await ends(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: it is for the shell.
    held(["sh", ["-c", "WORD=four; echo ${#WORD} ${WORD} $WORD $$HOME"]]),
    { ...process.env, WORD: "other", HOME: "/h" },
  );
  expect(out).toMatch(/^4 four four \d+HOME$/m);
});
