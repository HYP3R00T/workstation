// The files and the shell an agent's tools work with: Durable's own, with commands inside the fence and Core's keys and
// records out of reach (../fence). Each file is opened and checked here, and Durable then works on what is open, so a
// link that changes in between leads nowhere else.
import { lstat, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fenced, fenceState } from "../fence/fence.ts";
import { free, NotForAgents, withFile, withName } from "../fence/guard.ts";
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
  /Docker daemon at|"no new privileges" flag|DBus\.Error\.ServiceUnknown|Failed to connect to .*bus|(?:cannot open|no) display/i;
/** So that the agent asks instead of looking for a way round. */
const WHY =
  "[Workstation keeps Docker, sudo, systemd and the desktop out of agents' reach, because each could be used to answer for the person. If you need one, ask the person to run the command.]";

export class FencedEnv extends NodeExecutionEnv {
  #at(path: string): string {
    const plain = path.startsWith("file://")
      ? fileURLToPath(path)
      : path === "~" || path.startsWith("~/")
        ? homedir() + path.slice(1)
        : path;
    return isAbsolute(plain) ? resolve(plain) : resolve(this.cwd, plain);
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
      await mkdir(dirname(await free(at, { change: true })), {
        recursive: true,
      });
      return withFile(at, true, work);
    });
  }

  override async exec(...[command, options, context]: Parameters<Env["exec"]>) {
    if (typeof command === "string") {
      let end = "";
      const tell = options?.onOutput;
      const result = await super.exec(
        ["bash", "-c", TIDY, "bash", ...fenced("bash", ["-c", command]).flat()],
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
      if (fenceState().on && FENCED.test(end))
        tell?.(`${end.endsWith("\n") ? "" : "\n"}${WHY}\n`, context, {
          stream: "stderr",
        });
      return result;
    }
    const [program = "", ...args] = command;
    return super.exec(fenced(program, args).flat(), options, context);
  }

  override readTextFile(...[path, context]: Parameters<Env["readTextFile"]>) {
    return this.#do(path, (at) =>
      withFile(at, false, (held) => super.readTextFile(held, context)),
    );
  }

  override readBinaryFile(
    ...[path, context]: Parameters<Env["readBinaryFile"]>
  ) {
    return this.#do(path, (at) =>
      withFile(at, false, (held) => super.readBinaryFile(held, context)),
    );
  }

  override openTextLineReader(
    ...[path, context]: Parameters<Env["openTextLineReader"]>
  ) {
    return this.#do(path, (at) =>
      withFile(at, false, (held) => super.openTextLineReader(held, context)),
    );
  }

  override openBinaryReader(
    ...[path, options, context]: Parameters<Env["openBinaryReader"]>
  ) {
    return this.#do(path, async (at) => {
      // Durable says why it does not follow a link.
      if (options?.noFollow === true && (await lstat(at)).isSymbolicLink())
        return super.openBinaryReader(at, options, context);
      return withFile(at, false, (held) =>
        super.openBinaryReader(held, { ...options, noFollow: false }, context),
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
      return withFile(at, true, (held) =>
        super.truncateFile(held, size, context),
      );
    });
  }

  override renameFile(...[from, to, context]: Parameters<Env["renameFile"]>) {
    return this.#do(from, (source) =>
      withName(source, (held) =>
        this.#do(to, (target) =>
          withName(target, (place) => super.renameFile(held, place, context)),
        ),
      ),
    );
  }

  override remove(...[path, options, context]: Parameters<Env["remove"]>) {
    return this.#do(path, async (at) => {
      // Nothing there, or no folder for it: Durable knows whether that matters.
      if ((await lstat(dirname(at)).catch(() => undefined)) === undefined)
        return super.remove(at, options, context);
      return withName(at, (held) => super.remove(held, options, context));
    });
  }

  override listDir(...[path, context]: Parameters<Env["listDir"]>) {
    return this.#do(path, async (at) => {
      await free(at);
      return super.listDir(at, context);
    });
  }

  override openDirReader(...[path, context]: Parameters<Env["openDirReader"]>) {
    return this.#do(path, async (at) => {
      await free(at);
      return super.openDirReader(at, context);
    });
  }

  override createDir(
    ...[path, options, context]: Parameters<Env["createDir"]>
  ) {
    return this.#do(path, async (at) => {
      await free(at, { change: true });
      return super.createDir(at, options, context);
    });
  }
}
