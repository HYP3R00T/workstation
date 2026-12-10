// Core's log: one JSON object per line in ~/.workstation/logs/core.log, through pino. Secrets are removed from
// messages and from fields named like secrets. The file is rotated when it grows past a size, keeping a few old ones.
// Info and above are also printed to the terminal Core runs in, as short readable lines.
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import pino from "pino";
import { redact, SECRET_FIELDS } from "./redact.ts";

export const LOG_LEVELS = ["error", "warn", "info", "debug"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type LogFields = Record<string, unknown>;

export type Logger = {
  error(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  debug(message: string, fields?: LogFields): void;
  /** Change the level of the log file. */
  setLevel(level: LogLevel): void;
  close(): void;
};

/** A logger that writes nothing, for tests that do not look at the log. */
export const silentLogger: Logger = {
  error() {},
  warn() {},
  info() {},
  debug() {},
  setLevel() {},
  close() {},
};

export type LoggerOptions = {
  /** The folder for core.log and its rotated copies. */
  dir: string;
  level?: LogLevel;
  /** Print info and above to the terminal. Default true. */
  console?: boolean;
  /** Rotate when core.log is bigger than this. Default 10 MB. */
  maxBytes?: number;
  /** How many rotated files to keep (core.1.log is the newest). Default 3. */
  keep?: number;
};

/** core.log → core.1.log → core.2.log …; the oldest past `keep` is deleted. */
export function rotate(dir: string, keep: number): void {
  const file = (n: number) => join(dir, n === 0 ? "core.log" : `core.${n}.log`);
  if (!existsSync(file(0))) return;
  rmSync(file(keep), { force: true });
  for (let n = keep - 1; n >= 0; n--) {
    if (existsSync(file(n))) renameSync(file(n), file(n + 1));
  }
}

function errorFields(fields: LogFields | undefined): LogFields | undefined {
  if (fields === undefined) return undefined;
  const out: LogFields = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value instanceof Error) {
      out[name] = {
        type: value.name,
        message: redact(value.message),
        ...(value.stack === undefined ? {} : { stack: redact(value.stack) }),
      };
    } else if (typeof value === "string") {
      out[name] = redact(value);
    } else {
      out[name] = value;
    }
  }
  return out;
}

export function createLogger(options: LoggerOptions): Logger {
  mkdirSync(options.dir, { recursive: true, mode: 0o700 });
  const path = join(options.dir, "core.log");
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const keep = options.keep ?? 3;
  const size = () => (existsSync(path) ? statSync(path).size : 0);
  if (size() > maxBytes) rotate(options.dir, keep);

  const file = pino.destination({ dest: path, sync: true, mode: 0o600 });
  const streams: pino.StreamEntry[] = [{ level: "debug", stream: file }];
  if (options.console !== false) {
    streams.push({
      level: "info",
      stream: {
        write(line: string) {
          const entry = JSON.parse(line) as { level: number; msg: string };
          const print = entry.level >= 50 ? console.error : console.log;
          print(`core: ${entry.msg}`);
        },
      },
    });
  }
  const logger = pino(
    {
      level: options.level ?? "info",
      base: { pid: process.pid },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: {
        paths: SECRET_FIELDS.flatMap((name) => [name, `*.${name}`]),
        censor: "[hidden]",
      },
    },
    pino.multistream(streams),
  );

  let writes = 0;
  const write = (level: LogLevel) => (message: string, fields?: LogFields) => {
    const clean = errorFields(fields);
    if (clean === undefined) logger[level](redact(message));
    else logger[level](clean, redact(message));
    // Checking the size costs a system call, so do it every so often.
    if (++writes % 100 === 0 && size() > maxBytes) {
      rotate(options.dir, keep);
      file.reopen();
    }
  };
  return {
    error: write("error"),
    warn: write("warn"),
    info: write("info"),
    debug: write("debug"),
    setLevel(level) {
      logger.level = level;
    },
    close() {
      file.flushSync();
      file.end();
    },
  };
}
