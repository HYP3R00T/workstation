// "Report a problem": what someone who looks into one asks first, as text the owner reads before they pass it on.
// Nothing here sends it. Made without a running Core too, for the command: a problem may be that it does not start.
import { existsSync, readFileSync } from "node:fs";
import { homedir, hostname, release, userInfo } from "node:os";
import { join } from "node:path";
import type { AboutInfo, ProblemReport } from "@workstation/protocol";
import { redact } from "../../base/logging/redact.ts";
import { CODE } from "../../base/storage/app.ts";
import { type Channel, REPOSITORY } from "../lifecycle/releases.ts";

/** How many different problems of the log are in it, the newest. */
const PROBLEMS = 10;
/** Of each, the first places in the code. */
const PLACES = 4;

type Entry = {
  level?: string;
  time?: string;
  msg?: string;
  error?: { message?: string; stack?: string } | string;
  why?: string;
  /** What the page tells of its own errors. */
  message?: string;
  stack?: string;
};

export type ReportFacts = {
  logs: string;
  about: Pick<
    AboutInfo,
    "version" | "commit" | "branch" | "node" | "pi" | "unfenced"
  >;
  channel: Channel;
  /** Claude Code's version, or that it was not found; undefined where agents run on pi. */
  claude: string | undefined;
};

/** A name that is long enough to be one, wherever it stands alone. */
const named = (name: string): RegExp | undefined =>
  name.length < 3
    ? undefined
    : new RegExp(
        `(?<![\\w-])${name.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`,
        "gi",
      );

/** Without secrets, folders, addresses and names of this computer. Places in Workstation's own code stay. */
export function withoutPrivate(
  text: string,
  who = { home: homedir(), user: userInfo().username, computer: hostname() },
): string {
  let out = text
    .replaceAll("file://", "")
    // Where pnpm keeps a package says nothing, and looks like an address.
    .replace(/node_modules\/\.pnpm\/[^/\s]+\/node_modules\//g, "node_modules/")
    // Before keys: a long path looks like one.
    .replaceAll(CODE, "")
    .replaceAll(who.home, "~")
    .replace(/\b[a-z][\w+.-]*:\/\/[^\s"'<>)]+/gi, "[address]")
    .replace(/[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi, "[email]")
    // In quotes a name may hold spaces.
    .replace(/(["'`])~?\/[^"'`\n]+\1/g, "$1[path]$1")
    .replace(/(?<![\w./~])~?\/(?:[^\s"'`:,;()<>[\]]+)/g, "[path]")
    .replace(/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g, "[address]")
    .replace(
      /(?<![\w:])(?=[\da-f:]*:[\da-f:]*:)(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi,
      (found) => (/^\d\d:\d\d:\d\d$/.test(found) ? found : "[address]"),
    )
    .replace(
      /\b[\w-]+(?:\.[\w-]+)*\.(?:ts\.net|local|lan|internal)\b/gi,
      "[address]",
    );
  for (const [name, instead] of [
    [who.user, "[user]"],
    [who.computer, "[computer]"],
  ] as const) {
    const pattern = named(name);
    if (pattern !== undefined) out = out.replace(pattern, instead);
  }
  return redact(out);
}

function system(): string {
  const name = /^PRETTY_NAME="?([^"\n]*)/m.exec(
    existsSync("/etc/os-release")
      ? readFileSync("/etc/os-release", "utf8")
      : "",
  )?.[1];
  return `${name ?? process.platform}, Linux ${release()}, ${process.arch}`;
}

function entries(file: string): Entry[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      if (!/"level":"(?:error|warn)"/.test(line)) return [];
      try {
        return [JSON.parse(line) as Entry];
      } catch {
        return [];
      }
    });
}

/** The newest problems first, each once, with how often it came. */
function problems(logs: string): string[] {
  const found = new Map<string, { at: string; level: string; times: number }>();
  for (const entry of ["core.1.log", "core.log"].flatMap((name) =>
    entries(join(logs, name)),
  )) {
    const { error } = entry;
    const { message, stack = "" } =
      typeof error === "object"
        ? error
        : { ...entry, message: error ?? entry.message ?? entry.why };
    const places = stack
      .split("\n")
      .filter((line) => /^\s*at /.test(line))
      .slice(0, PLACES)
      .map((line) => `  ${line.trim()}`);
    const text = [
      [entry.msg, message].filter(Boolean).join(": ").trim(),
      ...places,
    ].join("\n");
    const known = found.get(text);
    found.delete(text);
    found.set(text, {
      at: entry.time ?? "",
      level: entry.level ?? "",
      times: (known?.times ?? 0) + 1,
    });
  }
  return [...found]
    .slice(-PROBLEMS)
    .reverse()
    .map(
      ([text, { at, level, times }]) =>
        `${at.slice(0, 16).replace("T", " ")} ${level}${times > 1 ? ` (${times} times)` : ""}: ${withoutPrivate(text)}`,
    );
}

export function problemReport(facts: ReportFacts): ProblemReport {
  const { about, channel, claude } = facts;
  const version =
    [about.version, about.commit].filter(Boolean).join(", ") || "unknown";
  const on = system();
  const last = problems(facts.logs);
  const text = [
    `Workstation: ${version}${about.version === undefined ? `, from its source${about.branch === undefined ? "" : ` (${withoutPrivate(about.branch)})`}` : ""}`,
    `Versions it gets: ${channel}`,
    `System: ${on}`,
    `Agents run on: ${claude === undefined ? `pi ${about.pi}` : `Claude Code, ${claude}`}`,
    `Protection: ${about.unfenced === undefined ? "on" : `off. ${withoutPrivate(`${about.unfenced.title}. ${about.unfenced.text}`)}`}`,
    `Node: ${about.node}`,
    "",
    last.length === 0
      ? "No errors in the log."
      : "Last errors in the log, UTC, the newest first:",
    ...last,
  ].join("\n");
  const form = new URL(`https://github.com/${REPOSITORY}/issues/new`);
  // The names of fields in .github/ISSUE_TEMPLATE/bug_report.yml.
  form.searchParams.set("template", "bug_report.yml");
  form.searchParams.set("version", version);
  form.searchParams.set("operating-system", on);
  return { text, form: form.href };
}
