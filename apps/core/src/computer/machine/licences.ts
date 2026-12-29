// The open-source packages Workstation is built from, with their licences. A package brings the list; the source asks
// pnpm for it.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Licence } from "@workstation/protocol";
import { CODE, packageIn, readJson } from "../../base/storage/app.ts";
import { fenced } from "../../safety/fence/fence.ts";

type Listed = {
  name: string;
  versions: string[];
  license?: string;
  author?: string;
  homepage?: string;
};

/** Every package that runs, of the source in `folder`. */
export async function listLicences(folder: string): Promise<Licence[]> {
  const { stdout } = await promisify(execFile)(
    ...fenced("pnpm", ["-r", "licenses", "list", "--prod", "--json"]),
    { cwd: folder, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 },
  );
  return Object.entries(JSON.parse(stdout) as Record<string, Listed[]>)
    .flatMap(([licence, packages]) =>
      packages
        .filter(({ name }) => !name.startsWith("@workstation/"))
        .map(({ name, versions, license, author, homepage }) => ({
          ...{ name, versions, licence: license ?? licence },
          ...(author === undefined ? {} : { author }),
          ...(homepage === undefined ? {} : { homepage }),
        })),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

let mine: Promise<Licence[]> | undefined;

/** Those of the Workstation that runs, read once. */
export function licences(): Promise<Licence[]> {
  mine ??= (
    packageIn(CODE) === undefined
      ? listLicences(CODE)
      : Promise.resolve(readJson<Licence[]>(join(CODE, "licences.json")) ?? [])
  ).catch(() => {
    mine = undefined;
    return [];
  });
  return mine;
}
