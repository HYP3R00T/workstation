// Work that takes more memory than Core should keep, done in a program of its own that ends when it is done: one order
// as JSON in, one answer out.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const LONGEST_MS = 120_000;

export type Answer<Made> = { made: Made } | { error: string };

/** Gives `order` to the program and returns what it made; throws with what it says is wrong. */
export async function askProgram<Made>(
  program: URL,
  order: unknown,
): Promise<Made> {
  const answer = await new Promise<Answer<Made>>((done, fail) => {
    const child = execFile(
      process.execPath,
      [fileURLToPath(program)],
      { maxBuffer: 256 * 1024 * 1024, timeout: LONGEST_MS },
      (error, stdout, stderr) => {
        try {
          done(JSON.parse(stdout) as Answer<Made>);
        } catch {
          fail(
            new Error(stderr.trim() || error?.message || "The build ended."),
          );
        }
      },
    );
    // It may have ended before it read this; what became of it is told above.
    child.stdin?.on("error", () => {});
    child.stdin?.end(JSON.stringify(order));
  });
  if ("error" in answer) throw new Error(answer.error);
  return answer.made;
}
