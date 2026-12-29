// The other computers the owner added, kept in `core/computers.json` on this one, and the line that runs a command on
// one of them (there.sh). Only the owner's own page changes them. docs/develop/safety.md says what is not protected there.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AddComputer,
  Computer,
  ComputerCheck,
} from "@workstation/protocol";
import type { z } from "zod";
import type { Logger } from "../../base/logging/logger.ts";
import { quote } from "../../base/shared/shell.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asList, readOrSetAside } from "../../base/storage/json-file.ts";
import { fenced } from "../../safety/fence/fence.ts";

const THERE = fileURLToPath(new URL("there.sh", import.meta.url));
const CHECK_MS = 30_000;

const parts = (address: string): { host: string; port: string } => {
  const [, host = "", port = ""] = /^(.*?)(?::(\d+))?$/.exec(address) ?? [];
  return { host, port };
};

/** ssh with nothing of Core's environment, inside the fence: its config is a file agents can change. */
function ssh(
  args: readonly string[],
  input = "",
): Promise<{ code: number; out: string; err: string }> {
  const { HOME, PATH, SSH_AUTH_SOCK, LANG } = process.env;
  return new Promise((resolve) => {
    const child = execFile(
      ...fenced("ssh", args),
      {
        timeout: CHECK_MS,
        env: { HOME, PATH, LANG, ...(SSH_AUTH_SOCK && { SSH_AUTH_SOCK }) },
      },
      (error, out, err) =>
        resolve({
          code: error === null ? 0 : Number(error.code) || 255,
          out,
          err: err || (error?.message ?? ""),
        }),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

/** Where ssh goes for an address, by its config now. */
async function leadsTo(address: string): Promise<string> {
  const { host, port } = parts(address);
  const { code, out, err } = await ssh([
    "-G",
    ...(port === "" ? [] : ["-p", port]),
    "--",
    host,
  ]);
  const of = (key: string) =>
    new RegExp(`^${key} (.+)$`, "m").exec(out)?.[1] ?? "";
  if (code !== 0 || of("hostname") === "")
    throw new WorkspaceError(
      400,
      `ssh does not take ${address}: ${err.trim()}`,
    );
  return `${of("user")}@${of("hostname")}:${of("port")}`;
}

/** What ssh says, with what to do about it. */
function whyNot(address: string, err: string): string {
  const { host, port } = parts(address);
  const line = `ssh ${port === "" ? "" : `-p ${port} `}${host}`;
  if (/Host key verification failed|host key is known/i.test(err))
    return `Its key is not known here yet. Run ${line} once in a terminal and check it.`;
  if (/Permission denied/i.test(err))
    return `It did not let ssh in without a password. ${line} must work without asking.`;
  return err.trim().split("\n").at(-1) || "It did not answer.";
}

export class Computers {
  readonly #file: string | undefined;
  #all: Computer[] = [];
  #saving: Promise<void> = Promise.resolve();

  private constructor(file: string | undefined) {
    this.#file = file;
  }

  /** Kept in `file`, or in memory only without one. */
  static async open(file: string | undefined, log: Logger): Promise<Computers> {
    const computers = new Computers(file);
    if (file !== undefined)
      computers.#all = readOrSetAside(file, asList<Computer>, log) ?? [];
    return computers;
  }

  list(): readonly Computer[] {
    return this.#all;
  }

  /** The ones that may be used. */
  get on(): readonly Computer[] {
    return this.#all.filter((item) => item.on);
  }

  get(id: string): Computer {
    const found = this.#all.find((item) => item.id === id);
    if (found === undefined) throw new WorkspaceError(404, "No such computer.");
    return found;
  }

  async add(asked: z.output<typeof AddComputer>): Promise<Computer> {
    const to = await leadsTo(asked.address);
    if (
      this.#all.some(
        ({ name }) => name.toLowerCase() === asked.name.toLowerCase(),
      )
    )
      throw new WorkspaceError(409, `There is a ${asked.name} already.`);
    const computer = { id: randomUUID(), ...asked, on: false, to };
    await this.#save([...this.#all, computer]);
    return computer;
  }

  /** Switching it on also takes where its address leads now. */
  async switch(id: string, on: boolean): Promise<Computer> {
    const known = this.get(id);
    const next = {
      ...known,
      on,
      to: on ? await leadsTo(known.address) : known.to,
    };
    await this.#save(this.#all.map((item) => (item.id === id ? next : item)));
    return next;
  }

  async remove(id: string): Promise<void> {
    this.get(id);
    await this.#save(this.#all.filter((item) => item.id !== id));
  }

  async check(id: string): Promise<ComputerCheck> {
    const { address, folder } = this.get(id);
    const { host, port } = parts(address);
    const { code, out, err } = await ssh(
      [
        ...["-T", "-a", "-x", "-o", "BatchMode=yes"],
        ...["-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=15"],
        ...["-o", "ClearAllForwardings=yes", "-o", "RemoteCommand=none"],
        ...["-o", "ControlPath=none", "-o", "PermitLocalCommand=no"],
        ...(port === "" ? [] : ["-p", port]),
        ...["--", host, "bash", "-s"],
      ],
      `rsync --version 2>/dev/null | grep -q '^rsync .*version 3' || { echo "It needs rsync, version 3 or later."; exit 3; }
mkdir -p ${quote(folder)} && [ -w ${quote(folder)} ] || { echo "It cannot make the folder ${folder}."; exit 3; }
echo "$(uname -s), $(getconf _NPROCESSORS_ONLN) processors"
`,
    );
    return code === 0
      ? { ok: true, says: out.trim() }
      : { ok: false, says: code === 3 ? out.trim() : whyNot(address, err) };
  }

  /** The line for bash that runs `command` there, from the folder it is started in. */
  async lineFor(
    { name, address, folder, to }: Computer,
    command: string,
    bring: readonly string[],
  ): Promise<string> {
    const now = await leadsTo(address);
    if (now !== to)
      throw new WorkspaceError(
        409,
        `${name} now leads to ${now}, not ${to} as when the person switched it on. If that is right, they switch it off and on again in Preferences, Tools.`,
      );
    const { host, port } = parts(address);
    return ["bash", THERE, name, host, port, folder, randomUUID(), command]
      .concat(bring)
      .map(quote)
      .join(" ");
  }

  #save(all: Computer[]): Promise<void> {
    this.#all = all;
    const file = this.#file;
    if (file === undefined) return Promise.resolve();
    this.#saving = this.#saving
      .catch(() => {})
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await writePrivateFile(file, `${JSON.stringify(all, null, 2)}\n`);
      });
    return this.#saving;
  }
}
