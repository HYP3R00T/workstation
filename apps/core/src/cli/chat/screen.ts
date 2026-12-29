// What the chat writes to the terminal beside the answers.
import { stdout } from "node:process";
import { messageOf } from "../../base/shared/errors.ts";

export const dim = (text: string) =>
  stdout.isTTY ? `\x1b[2m${text}\x1b[0m` : text;
export const bold = (text: string) =>
  stdout.isTTY ? `\x1b[1m${text}\x1b[0m` : text;

export const note = (text: string): void => void stdout.write(`${dim(text)}\n`);

/** What went wrong beside the talk is said, and the chat goes on. */
export const quietly = (work: Promise<unknown>): void =>
  void work.catch((error: unknown) => note(`! ${messageOf(error)}`));
