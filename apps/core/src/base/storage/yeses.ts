// What the owner agreed to on this computer, each with the mark of exactly what they saw (base/shared/fingerprint.ts). A change in
// the thing asks again, and a folder copied to another computer brings none of these along.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { type Logger, silentLogger } from "../logging/logger.ts";
import { writePrivateFile } from "./home.ts";
import { asRecord, readOrSetAside } from "./json-file.ts";
import { RunRecord } from "./run-record.ts";

export type Agreed = "on" | "off" | "changed";

/** What a yes is to, in words: "mcp:own/git" is the MCP server git, "studio:video" a studio, and the rest are tools. */
function nameOf(key: string): string {
  const name = key.slice(key.lastIndexOf("/") + 1);
  return key.startsWith("mcp:")
    ? `the MCP server ${name}`
    : key.startsWith("studio:") && !key.includes("/")
      ? `what the studio ${key.slice("studio:".length)} asks for`
      : `the tool ${name}`;
}

export class Yeses {
  /** Where each yes, and each taken back, is written down too. */
  readonly record: RunRecord;
  readonly #file: string | undefined;
  #marks: Record<string, string> = {};
  #saving: Promise<void> = Promise.resolve();

  private constructor(file: string | undefined, record: RunRecord) {
    this.#file = file;
    this.record = record;
  }

  /** Kept in `file`, or in memory only without one. */
  static async open(
    file: string | undefined,
    record = new RunRecord(),
    log: Pick<Logger, "warn"> = silentLogger,
  ): Promise<Yeses> {
    const yeses = new Yeses(file, record);
    if (file !== undefined)
      yeses.#marks = readOrSetAside(file, asRecord<string>, log) ?? {};
    return yeses;
  }

  state(key: string, mark: string): Agreed {
    const agreed = this.#marks[key];
    return agreed === undefined ? "off" : agreed === mark ? "on" : "changed";
  }

  /** A yes to `mark`, with `what` they saw, or the yes taken back. */
  set(key: string, mark: string | undefined, what = ""): Promise<void> {
    const before = this.#marks[key];
    if (before !== mark)
      this.record.add({
        kind: mark === undefined ? "no" : "yes",
        who: "You",
        text: `${mark === undefined ? "Took back your yes to" : "Allowed"} ${nameOf(key)}${what === "" ? "" : `\n${what}`}`,
        subject: key,
      });
    const { [key]: _was, ...others } = this.#marks;
    this.#marks = mark === undefined ? others : { ...others, [key]: mark };
    const file = this.#file;
    if (file === undefined) return Promise.resolve();
    const text = `${JSON.stringify(this.#marks)}\n`;
    this.#saving = this.#saving
      .catch(() => {})
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await writePrivateFile(file, text);
      });
    return this.#saving;
  }
}
