// The desktop app's file, as a package names it (docs/develop/parts.md).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { needSystemProgram } from "../shared/system-programs.ts";
import type { Download, Part } from "./app.ts";

/** What a package says of the desktop app in `file`: which it is, and how to know it when it comes from `url`. */
export function downloadOf(
  file: string,
  url: string = pathToFileURL(file).href,
): Download {
  const part = execFileSync(
    needSystemProgram("tar"),
    ["-xzOf", file, "--wildcards", "--no-wildcards-match-slash", "*/part.json"],
    { encoding: "utf8" },
  );
  const { version, protocol } = JSON.parse(part) as Part;
  return { version, protocol, url, sha256: checksum(file) };
}

export const checksum = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
