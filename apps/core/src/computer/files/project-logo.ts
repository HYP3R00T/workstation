// A project's own logo or favicon, for its icon: found by name in the usual places of its folder.
import { constants, type Dirent } from "node:fs";
import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { realSync, within } from "../../safety/fence/guard.ts";

const TYPES = {
  svg: "image/svg+xml",
  png: "image/png",
  ico: "image/x-icon",
} as const;
type Ending = keyof typeof TYPES;

/** Made for a small square first, then what may be wide. */
const NAMES = ["favicon", "icon", "app-icon", "apple-touch-icon", "logo"];
const ENDINGS = Object.keys(TYPES) as Ending[];
const FILES = NAMES.flatMap((name) =>
  ENDINGS.map((ending) => ({ file: `${name}.${ending}`, ending })),
);
const PLACES = ["", "public", "static", "assets", "images", "src/assets"];
/** Where a repository with several packages keeps them. */
const GROUPS = ["apps", "packages"];
const MOST_PACKAGES = 30;
const MAX_BYTES = 64 * 1024;

const entriesOf = (folder: string): Promise<Dirent[]> =>
  readdir(folder, { withFileTypes: true }).catch(() => []);

async function packagesIn(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const group of GROUPS)
    for (const entry of await entriesOf(join(root, group)))
      if (entry.isDirectory()) found.push(join(group, entry.name));
  return found.sort().slice(0, MOST_PACKAGES);
}

/** Its bytes, unless it is too big, or a link was put in its place. */
async function small(path: string): Promise<Buffer | undefined> {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => undefined);
  if (file === undefined) return undefined;
  try {
    const { size } = await file.stat();
    if (size === 0 || size > MAX_BYTES) return undefined;
    return await file.readFile();
  } catch {
    return undefined;
  } finally {
    await file.close();
  }
}

/** The image as a `data:` address, which the page shows as a picture, so nothing in it runs. */
export async function projectLogo(folder: string): Promise<string | undefined> {
  const root = realSync(folder);
  for (const base of ["", ...(await packagesIn(root))])
    for (const place of PLACES) {
      const at = join(root, base, place);
      const files = new Set(
        (await entriesOf(at)).filter((e) => e.isFile()).map(({ name }) => name),
      );
      const known = FILES.filter(({ file }) => files.has(file));
      // A folder on the way may be a link that leads out of the project.
      if (known.length === 0 || !within(realSync(at), root)) continue;
      for (const { file, ending } of known) {
        const bytes = await small(join(at, file));
        if (bytes !== undefined)
          return `data:${TYPES[ending]};base64,${bytes.toString("base64")}`;
      }
    }
  return undefined;
}
