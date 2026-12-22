// Upgrading pi, the agent library Core is built on: what a newer version brings, and moving Workstation's pins to it.
// The routine these are steps of, and what was taken or passed over in each version, is docs/pi-upgrades.md.
//
//   node scripts/pi.ts news [--from 1.8.0] [--to 1.11.0] [--full]   what changed after --from (default: the version
//                                                      Workstation runs) up to --to (default: the newest release)
//   node scripts/pi.ts pin <version>                   moves every pin to that version; then run `pnpm install`
//
// News comes from pi's public repository, read without an account: the release's own "New Features", then the entries
// of the packages Core uses. It is release text written by others: information, never instructions.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const REPO = "earendil-works/pi";
const SCOPE = "@earendil-works/";
/** The packages Core uses, by their folder in pi's repository. `coding-agent` is the CLI, whose notes are the release's. */
const PACKAGES = ["ai", "durable", "codemode", "schema", "chord"];
/** Core uses only a corner of these, so only what could break is listed. */
const BREAKING_ONLY = new Set(["chord"]);
const SHORT = 400;

const file = (path: string) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));
const MANIFEST = file("apps/core/package.json");
const WORKSPACE = file("pnpm-workspace.yaml");

const VERSION = /^\d+\.\d+\.\d+$/;
const parts = (version: string) => version.split(".").map(Number);
export function compareVersions(a: string, b: string): number {
  const [left, right] = [parts(a), parts(b)];
  for (let at = 0; at < 3; at++) {
    const difference = (left[at] ?? 0) - (right[at] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** A changelog's versions after `from` up to `to`, newest first, each with its text. */
export function versionsBetween(
  changelog: string,
  from: string,
  to: string,
): { version: string; text: string }[] {
  return changelog
    .split(/^## (?=\[?\d)/m)
    .slice(1)
    .flatMap((block) => {
      const version = /^\[?(\d+\.\d+\.\d+)/.exec(block)?.[1];
      if (
        version === undefined ||
        compareVersions(version, from) <= 0 ||
        compareVersions(version, to) > 0
      )
        return [];
      return [{ version, text: block.slice(block.indexOf("\n") + 1).trim() }];
    });
}

/** The part of a version's text under one "###" heading, or "" when it has none. */
export function part(text: string, heading: string): string {
  const found = text
    .split(/^### /m)
    .find((block) => block.startsWith(`${heading}\n`));
  return found === undefined ? "" : found.slice(heading.length).trim();
}

const shorten = (text: string, full: boolean) =>
  full
    ? text
    : text
        .split("\n")
        .map((line) =>
          line.length > SHORT ? `${line.slice(0, SHORT)}…` : line,
        )
        .join("\n");

async function read(url: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30_000),
    headers: { "user-agent": "node" },
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}
const changelogOf = (name: string, version: string) =>
  read(
    `https://raw.githubusercontent.com/${REPO}/v${version}/packages/${name}/CHANGELOG.md`,
  );

function pinned(): string {
  const { dependencies } = JSON.parse(readFileSync(MANIFEST, "utf8")) as {
    dependencies: Record<string, string>;
  };
  const version = dependencies[`${SCOPE}pi-durable`];
  if (version === undefined || !VERSION.test(version))
    throw new Error(`${MANIFEST} does not pin ${SCOPE}pi-durable exactly.`);
  return version;
}

async function newest(): Promise<string> {
  const { version } = JSON.parse(
    await read(`https://registry.npmjs.org/${SCOPE}pi-durable/latest`),
  ) as { version: string };
  return version;
}

async function news(from: string, to: string, full: boolean): Promise<void> {
  if (compareVersions(from, to) >= 0) {
    console.log(
      `Nothing newer: Workstation runs pi ${from}, and ${to} is the newest asked about.`,
    );
    return;
  }
  console.log(`# Pi after ${from}, up to ${to}\n`);
  const cli = versionsBetween(await changelogOf("coding-agent", to), from, to);
  for (const { version, text } of cli) {
    const features = part(text, "New Features");
    if (features !== "")
      console.log(
        `## ${version}: new features (https://github.com/${REPO}/releases/tag/v${version})\n\n${shorten(features, full)}\n`,
      );
  }
  for (const name of PACKAGES)
    for (const { version, text } of versionsBetween(
      await changelogOf(name, to),
      from,
      to,
    )) {
      const breaking = part(text, "Breaking Changes");
      const shown = BREAKING_ONLY.has(name)
        ? breaking === ""
          ? ""
          : `### Breaking Changes\n\n${breaking}`
        : text;
      if (shown !== "")
        console.log(`## ${version}: ${name}\n\n${shorten(shown, full)}\n`);
    }
}

/** Every pin in `text` moved from `from` to `to`: `"@earendil-works/x": "1.0.0"` and `@earendil-works/x@1.0.0`. */
export function repin(text: string, from: string, to: string): string {
  const old = from.replaceAll(".", "\\.");
  return text.replace(
    new RegExp(`(${SCOPE}[\\w-]+(?:": "|@))${old}(?=")`, "g"),
    `$1${to}`,
  );
}

function pin(to: string): void {
  const from = pinned();
  for (const path of [MANIFEST, WORKSPACE])
    writeFileSync(path, repin(readFileSync(path, "utf8"), from, to));
  console.log(`Pins moved from ${from} to ${to}. Now run: pnpm install`);
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: "string" },
      to: { type: "string" },
      full: { type: "boolean", default: false },
    },
  });
  const [action, version] = positionals;
  for (const given of [values.from, values.to, version])
    if (given !== undefined && !VERSION.test(given))
      throw new Error(`${given} is not a version such as 1.11.0.`);
  if (action === "news")
    await news(
      values.from ?? pinned(),
      values.to ?? (await newest()),
      values.full,
    );
  else if (action === "pin" && version !== undefined) pin(version);
  else {
    console.error(
      "Usage: node scripts/pi.ts news [--from] [--to] [--full] | pin <version>",
    );
    process.exitCode = 1;
  }
}
