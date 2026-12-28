// The files and the shell an agent's tools work with: Durable's own, with commands inside the fence and Core's keys and
// records out of reach (safety/fence). Each file is opened and checked here, and Durable then works on what is open, so a
// link that changes in between leads nowhere else.
import { lstat, mkdir, mkdtemp } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fenced, fenceState } from "../../safety/fence/fence.ts";
import {
  free,
  NotForAgents,
  withFile,
  withName,
} from "../../safety/fence/guard.ts";
import { held } from "../../safety/fence/hold.ts";
import { reachRule, whyReadOnly } from "../../safety/fence/reach.ts";
import { RAN_OUT, room } from "../../safety/fence/room.ts";
import {
  fromInside,
  ruleOf,
  sandboxOf,
  tempOf,
  whyBoxed,
} from "../../safety/fence/sandbox.ts";
import { FileError, NodeExecutionEnv } from "./durable-env.ts";

type Env = NodeExecutionEnv;
type Outcome = { ok: true } | { ok: false; error: FileError };

const CODES: Record<string, FileError["code"]> = {
  ENOENT: "not_found",
  EACCES: "permission_denied",
  EPERM: "permission_denied",
  ENOTDIR: "not_directory",
  EISDIR: "is_directory",
};

/**
 * What a command leaves running ends with it: it has a process group of its own, so this reaches only what it started.
 * The command's exit code stays.
 */
const TIDY = `trap 'c=$?; trap "" TERM; kill -TERM 0 2>/dev/null; exit $c' EXIT; "$@"`;

/** What programs say when the fence is in their way. */
const FENCED =
  /Docker daemon at|"no new privileges" flag|DBus\.Error\.ServiceUnknown|Failed to connect to .*bus|(?:cannot open|no) display|\/dev\/(?:video|snd|input|uinput|kvm|fuse)/i;
/** So that the agent asks instead of looking for a way round. */
const WHY =
  "[Workstation keeps Docker, sudo, systemd, the desktop and most devices out of agents' reach, because each could be used to answer for the person or to watch them. If you need one, ask the person to run the command.]";

const commandLine = ([program = "", ...args]: string[]): [string, string[]] => [
  program,
  args,
];

type Where = { folder: string; conversation: number | undefined };

/** The program that runs a shell command inside the fence, with what it leaves running ended when it ends. */
export const fencedCommand = (command: string, where: Where): string[] => [
  "bash",
  "-c",
  TIDY,
  "bash",
  ...fenced("bash", ["-c", command], where).flat(),
];

/** What the fence had to do with how a command ended, from the end of what it printed. */
export const whyStopped = (
  command: string,
  end: string,
  since: number,
  { folder, conversation }: Where,
): string | undefined =>
  // Said by the shell when something it ran was killed.
  (/\bKilled\b/.test(end) && room.ranOut() ? RAN_OUT : undefined) ??
  whyBoxed(folder, command, end, since, conversation) ??
  (fenceState().on
    ? (whyReadOnly(end) ?? (FENCED.test(end) ? WHY : undefined))
    : undefined);

/** Where a path an agent there gave leads, and what it may do with it. */
export function pathFor(path: string, { folder, conversation }: Where) {
  const plain = path.startsWith("file://")
    ? fileURLToPath(path)
    : path === "~" || path.startsWith("~/")
      ? homedir() + path.slice(1)
      : path;
  const at = isAbsolute(plain) ? resolve(plain) : resolve(folder, plain);
  const sandbox = sandboxOf(folder, conversation);
  return sandbox === undefined
    ? { at, rule: reachRule(conversation) }
    : { at: fromInside(sandbox, at), rule: ruleOf(sandbox) };
}

export class FencedEnv extends NodeExecutionEnv {
  /** Whose yeses count (safety/fence/reach.ts). */
  readonly #conversation: number | undefined;

  constructor({ cwd, conversation }: { cwd: string; conversation?: number }) {
    super({ cwd });
    this.#conversation = conversation;
  }

  get #where() {
    return { folder: this.cwd, conversation: this.#conversation };
  }

  get #sandbox() {
    return sandboxOf(this.cwd, this.#conversation);
  }

  #at(path: string): string {
    return pathFor(path, this.#where).at;
  }

  /** What may be changed here, and in a project's sandbox also what may be read. */
  get #rule() {
    return pathFor(".", this.#where).rule;
  }

  /** Does the work, and says what is wrong in terms of the path that was asked for. */
  async #do<T extends Outcome>(
    path: string,
    work: (path: string) => Promise<T>,
  ): Promise<T> {
    let error: FileError;
    let at = path;
    try {
      at = this.#at(path);
      const result = await work(at);
      if (result.ok || !result.error.message.includes("/proc/self/fd/"))
        return result;
      error = new FileError(
        result.error.code,
        result.error.message.replace(/\/proc\/self\/fd\/\d+[^']*/g, at),
        at,
      );
    } catch (thrown) {
      const cause = thrown as NodeJS.ErrnoException;
      error = new FileError(
        CODES[cause.code ?? ""] ??
          (cause instanceof NotForAgents ? "permission_denied" : "invalid"),
        cause.message,
        at,
        cause,
      );
    }
    return { ok: false, error } as unknown as T;
  }

  /** Writes through an open file, whose folders are made first. */
  #write(
    path: string,
    work: (path: string) => ReturnType<Env["writeFile"]>,
  ): ReturnType<Env["writeFile"]> {
    return this.#do(path, async (at) => {
      const rule = this.#rule;
      await mkdir(dirname(await free(at, { change: true, rule })), {
        recursive: true,
      });
      return withFile(at, true, work, rule);
    });
  }

  override async exec(...[command, options, context]: Parameters<Env["exec"]>) {
    if (typeof command === "string") {
      let end = "";
      const since = Date.now();
      const tell = options?.onOutput;
      const result = await super.exec(
        held(
          commandLine(fencedCommand(command, this.#where)),
          this.#where,
        ).flat(),
        tell === undefined
          ? options
          : {
              ...options,
              onOutput: (text, ...rest) => {
                end = (end + text).slice(-2000);
                tell(text, ...rest);
              },
            },
        context,
      );
      const why = whyStopped(command, end, since, this.#where);
      if (why !== undefined)
        tell?.(`${end.endsWith("\n") ? "" : "\n"}${why}\n`, context, {
          stream: "stderr",
        });
      return result;
    }
    const [program = "", ...args] = command;
    return super.exec(
      held(fenced(program, args, this.#where), this.#where).flat(),
      options,
      context,
    );
  }

  override readTextFile(...[path, context]: Parameters<Env["readTextFile"]>) {
    return this.#do(path, (at) =>
      withFile(
        at,
        false,
        (held) => super.readTextFile(held, context),
        this.#rule,
      ),
    );
  }

  override readBinaryFile(
    ...[path, context]: Parameters<Env["readBinaryFile"]>
  ) {
    return this.#do(path, (at) =>
      withFile(
        at,
        false,
        (held) => super.readBinaryFile(held, context),
        this.#rule,
      ),
    );
  }

  override openTextLineReader(
    ...[path, context]: Parameters<Env["openTextLineReader"]>
  ) {
    return this.#do(path, (at) =>
      withFile(
        at,
        false,
        (held) => super.openTextLineReader(held, context),
        this.#rule,
      ),
    );
  }

  override openBinaryReader(
    ...[path, options, context]: Parameters<Env["openBinaryReader"]>
  ) {
    return this.#do(path, async (at) => {
      // Durable says why it does not follow a link.
      await free(dirname(at), { rule: this.#rule });
      if (options?.noFollow === true && (await lstat(at)).isSymbolicLink())
        return super.openBinaryReader(at, options, context);
      return withFile(
        at,
        false,
        (held) =>
          super.openBinaryReader(
            held,
            { ...options, noFollow: false },
            context,
          ),
        this.#rule,
      );
    });
  }

  override writeFile(
    ...[path, content, context]: Parameters<Env["writeFile"]>
  ) {
    return this.#write(path, (held) => super.writeFile(held, content, context));
  }

  override appendFile(
    ...[path, content, context]: Parameters<Env["appendFile"]>
  ) {
    return this.#write(path, (held) =>
      super.appendFile(held, content, context),
    );
  }

  override truncateFile(
    ...[path, size, context]: Parameters<Env["truncateFile"]>
  ) {
    return this.#do(path, async (at) => {
      await lstat(at);
      return withFile(
        at,
        true,
        (held) => super.truncateFile(held, size, context),
        this.#rule,
      );
    });
  }

  override renameFile(...[from, to, context]: Parameters<Env["renameFile"]>) {
    return this.#do(from, (source) =>
      withName(
        source,
        (held) =>
          this.#do(to, (target) =>
            withName(
              target,
              (place) => super.renameFile(held, place, context),
              this.#rule,
            ),
          ),
        this.#rule,
      ),
    );
  }

  override remove(...[path, options, context]: Parameters<Env["remove"]>) {
    return this.#do(path, async (at) => {
      // Nothing there, or no folder for it: Durable knows whether that matters.
      if ((await lstat(dirname(at)).catch(() => undefined)) === undefined)
        return super.remove(at, options, context);
      return withName(
        at,
        (held) => super.remove(held, options, context),
        this.#rule,
      );
    });
  }

  override listDir(...[path, context]: Parameters<Env["listDir"]>) {
    return this.#do(path, async (at) => {
      await free(at, { rule: this.#rule });
      return super.listDir(at, context);
    });
  }

  override openDirReader(...[path, context]: Parameters<Env["openDirReader"]>) {
    return this.#do(path, async (at) => {
      await free(at, { rule: this.#rule });
      return super.openDirReader(at, context);
    });
  }

  override createDir(
    ...[path, options, context]: Parameters<Env["createDir"]>
  ) {
    return this.#do(path, async (at) => {
      await free(at, { change: true, rule: this.#rule });
      return super.createDir(at, options, context);
    });
  }

  override fileInfo(...[path, context]: Parameters<Env["fileInfo"]>) {
    return super.fileInfo(this.#at(path), context);
  }

  override canonicalPath(...[path, context]: Parameters<Env["canonicalPath"]>) {
    return super.canonicalPath(this.#at(path), context);
  }

  override async createTempDir(
    ...[prefix, context]: Parameters<Env["createTempDir"]>
  ): ReturnType<Env["createTempDir"]> {
    const sandbox = this.#sandbox;
    if (sandbox === undefined) return super.createTempDir(prefix, context);
    const value = await mkdtemp(join(tempOf(sandbox), prefix ?? "tmp-"));
    return { ok: true, value };
  }
}
