// Reads an add-on from a git repository at a link, without running or writing any of it: git only fetches, with nobody's
// settings and no hooks, and the files are read out of what it fetched, so nothing is checked out. A file that could lead
// elsewhere, such as a symbolic link, refuses the whole of it.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { needSystemProgram } from "../fence/system-programs.ts";
import { RequestError } from "../shared/errors.ts";

/** Where an add-on is: a repository, a branch or tag in it, and a folder in that. */
export type Source = { url: string; ref?: string; path?: string };
export type LinkFile = { path: string; run: boolean; data: Buffer };
export type Fetched = { commit: string; files: LinkFile[]; tree: string };

const MOST_FILES = 3000;
const MOST_BYTES = 50 * 1024 * 1024;
/** What git may write for one repository, in blocks of 1024 bytes. */
const MOST_FETCHED = 300 * 1024;
const FETCH_MS = 2 * 60_000;
const wrong = (why: string) => new RequestError(400, why);
const run = promisify(execFile);

/** Whether `path` names a file inside a folder, in letters that mean the same everywhere. */
const plain = (path: string): boolean =>
  path.length < 400 &&
  !/[\\\p{Cc}]/u.test(path) &&
  path
    .split("/")
    .every(
      (part) =>
        part !== "" &&
        part !== "." &&
        part !== ".." &&
        part.toLowerCase() !== ".git",
    );

const sameFolder = (path: string | undefined): string | undefined => {
  const inside = path?.replace(/^\/+|\/+$/g, "") ?? "";
  if (inside === "") return undefined;
  if (!plain(inside)) throw wrong("The folder in that link is not one.");
  return inside;
};

/** Reads a link such as a repository's page, a folder's page in it, or `owner/repository`. `files` is for tests. */
export function sourceOf(link: string, files = false): Source {
  const text = link.trim();
  const short = /^[\w-]+\/[\w.-]+$/.test(text)
    ? `https://github.com/${text}`
    : text;
  const address = URL.parse(short);
  if (address === null) throw wrong("That is not a link.");
  if (files && address.protocol === "file:")
    return {
      url: `file://${address.pathname}`,
      ...(address.hash && { path: address.hash.slice(1) }),
    };
  if (address.protocol !== "https:")
    throw wrong("Only links that begin with https:// work.");
  if (address.username !== "" || address.password !== "")
    throw wrong("Take the name and password out of the link.");
  const at = decodeURIComponent(address.pathname).replace(/\/+$/, "");
  // GitHub, Codeberg and the like: owner/repository; GitLab puts /-/ before the rest.
  const [, repository = "", rest = ""] = /^(\/.+?)\/-\/tree\/(.+)$/.exec(at) ??
    /^(\/[^/]+\/[^/]+)\/(?:tree|src\/branch)\/(.+)$/.exec(at) ?? ["", at, ""];
  if (!plain(repository.slice(1))) throw wrong("That link has no repository.");
  const [ref, ...folders] = rest.split("/");
  const path = sameFolder(folders.join("/"));
  if (ref !== undefined && ref !== "" && !/^[\w][\w.-]*$/.test(ref))
    throw wrong("That branch has a name this cannot read.");
  return {
    url: `${address.origin}${encodeURI(repository.replace(/\.git$/, ""))}.git`,
    ...(ref ? { ref } : {}),
    ...(path === undefined ? {} : { path }),
  };
}

/** What the files are, whatever they are called and wherever they lie: a yes to one is a yes to these. */
export function treeOf(files: readonly LinkFile[]): string {
  const all = createHash("sha256");
  for (const { path, run: runs, data } of [...files].sort((a, b) =>
    a.path < b.path ? -1 : 1,
  ))
    all.update(
      `${JSON.stringify([path, runs])}${createHash("sha256").update(data).digest("hex")}\n`,
    );
  return all.digest("hex");
}

export async function fetchSource(
  { url, ref, path }: Source,
  files = false,
): Promise<Fetched> {
  const folder = await mkdtemp(join(tmpdir(), "workstation-link-"));
  const program = needSystemProgram("git");
  const git = async (args: readonly string[]) =>
    (
      await run(
        needSystemProgram("bash"),
        [
          "-c",
          `ulimit -f ${MOST_FETCHED}; exec "$0" "$@"`,
          program,
          ...[
            "protocol.allow=never",
            `protocol.${files ? "file" : "https"}.allow=always`,
            "core.hooksPath=/dev/null",
            "fetch.fsckObjects=true",
            "http.lowSpeedLimit=1000",
            "http.lowSpeedTime=20",
            // Nobody's sign-in goes anywhere: a private repository is out of reach.
            "credential.helper=",
            // A link leads to the site it names and no other.
            "http.followRedirects=false",
            "gc.auto=0",
            "maintenance.auto=false",
            "core.bigFileThreshold=20m",
          ].flatMap((setting) => ["-c", setting]),
          ...args,
        ],
        {
          cwd: folder,
          timeout: FETCH_MS,
          encoding: "buffer",
          maxBuffer: MOST_BYTES * 2,
          env: {
            PATH: "/usr/bin:/bin",
            // Away from a .netrc.
            HOME: folder,
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_TERMINAL_PROMPT: "0",
            GIT_ASKPASS: "",
            GIT_CEILING_DIRECTORIES: folder,
            LC_ALL: "C",
          },
        },
      )
    ).stdout;
  try {
    await git(["init", "--quiet", "--bare", "--template=", "."]);
    await git([
      "fetch",
      "--quiet",
      "--depth=1",
      "--no-tags",
      "--no-recurse-submodules",
      "--",
      url,
      ref ?? "HEAD",
    ]).catch((error: { stderr?: Buffer; killed?: boolean }) => {
      throw wrong(whyNot(String(error.stderr ?? ""), error.killed === true));
    });
    const commit = String(
      await git(["rev-parse", "FETCH_HEAD^{commit}"]),
    ).trim();
    const listed = String(await git(["ls-tree", "-r", "-l", "-z", commit]))
      .split("\0")
      .filter((line) => line !== "")
      .map((line) => {
        const [about = "", name = ""] = [
          line.slice(0, line.indexOf("\t")),
          line.slice(line.indexOf("\t") + 1),
        ];
        const [mode = "", kind = "", id = "", size = ""] = about.split(/ +/);
        return { mode, kind, id, size: Number(size), name };
      });
    const under = path === undefined ? "" : `${path}/`;
    const mine = listed.flatMap((item) =>
      item.name.startsWith(under)
        ? [{ ...item, name: item.name.slice(under.length) }]
        : [],
    );
    if (!mine.some(({ name }) => name === "studio.json")) {
      const others = listed
        .filter(({ name }) => /^(.+\/)?studio\.json$/.test(name))
        .map(({ name }) => name.slice(0, -"/studio.json".length));
      throw wrong(
        others.length === 0
          ? "There is no add-on there: it has no studio.json."
          : `There is no studio.json there. These folders have one: ${others.slice(0, 10).join(", ")}.`,
      );
    }
    if (mine.length > MOST_FILES)
      throw wrong(`It has ${mine.length} files, more than an add-on should.`);
    for (const { mode, name } of mine) {
      if (!plain(name))
        throw wrong(
          `It has a file whose name cannot be used: ${JSON.stringify(name.slice(0, 80))}.`,
        );
      if (mode === "120000")
        throw wrong(`It holds a link, ${name}, which could lead anywhere.`);
      if (mode !== "100644" && mode !== "100755")
        throw wrong(
          `It holds another repository, ${name}, which this does not fetch.`,
        );
    }
    if (mine.reduce((sum, { size }) => sum + size, 0) > MOST_BYTES)
      throw wrong("It is over 50 MB.");
    const read: LinkFile[] = [];
    for (const { id, mode, name } of mine)
      read.push({
        path: name,
        run: mode === "100755",
        data: await git(["cat-file", "blob", id]),
      });
    return { commit, files: read, tree: treeOf(read) };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function whyNot(said: string, late: boolean): string {
  if (late || /too slow|timed out/i.test(said))
    return "The repository took too long to answer.";
  if (/error: 30\d|redirect/i.test(said))
    return "The repository has moved. Use its new link.";
  if (
    /could not read Username|Authentication failed|not found|does not (exist|appear to be)/i.test(
      said,
    )
  )
    return "There is no such repository, or it is private.";
  if (/couldn't find remote ref/i.test(said))
    return "The repository has no such branch or tag.";
  if (/file size limit|File too large|signal 25/i.test(said))
    return "The repository is too large.";
  return `It could not be fetched: ${said.trim().split("\n").at(-1)?.slice(0, 200) ?? ""}`;
}
