// What makes the page of Workstation Dev (pitchfork.toml) its own: its name, its icon, a line that says which code it
// shows, and no sign-in to do by hand. It is part of the web dev server alone, never of the page that is built.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { type IncomingMessage, request } from "node:http";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Plugin } from "vite";

const TREE = fileURLToPath(new URL("../../../", import.meta.url));
const ICON = fileURLToPath(new URL("../public/favicon.svg", import.meta.url));
const COLOUR = "#f59e0b";
/** How long a page waits for Core, which starts again whenever its code changes. */
const WAIT_MS = 15_000;

type Options = {
  /** Core's address, and the one name and port the page is opened by. */
  core: string;
  host: string;
  /** Where Core keeps its owner token. */
  token: string;
};

/** Whether a browser opens the page itself, and not a file, a call or a frame of it. */
const opensPage = ({ method, headers, url = "/" }: IncomingMessage) =>
  method === "GET" &&
  (headers["sec-fetch-dest"] ?? "document") === "document" &&
  (headers.accept ?? "").includes("text/html") &&
  !/^\/(api|login)\b/.test(url);

/**
 * What a link on another site opens first. A browser keeps the sign-in back from a page that another site opened, and
 * from all it is redirected to, so the page is opened once more from here. What follows the # comes along.
 */
const AGAIN = "/?open";
const OPEN_AGAIN = `<!doctype html><script>location.replace("${AGAIN}" + location.hash)</script>`;

/** Asks Core as the page's own address does, by which it knows the sign-in's cookie. */
const ask = (
  { core, host }: Options,
  method: string,
  path: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> =>
  new Promise((done, fail) => {
    request(
      new URL(path, core),
      { method, headers: { ...headers, host } },
      (answer) => {
        let body = "";
        answer.setEncoding("utf8").on("data", (part) => {
          body += part;
        });
        answer.once("end", () =>
          done({ status: answer.statusCode ?? 0, body }),
        );
        answer.once("error", fail);
      },
    )
      .once("error", fail)
      .end();
  });

/** The login link a browser without a sign-in is sent to; undefined when it has one, or Core does not answer. */
async function signIn(
  options: Options,
  cookie = "",
): Promise<string | undefined> {
  for (const until = Date.now() + WAIT_MS; Date.now() < until; ) {
    try {
      const now = await ask(options, "GET", "/api/session", { cookie });
      if (now.status !== 401) return undefined;
      const token = (await readFile(options.token, "utf8")).trim();
      const link = await ask(options, "POST", "/api/login-links", {
        authorization: `Bearer ${token}`,
      });
      return link.status === 200
        ? (JSON.parse(link.body) as { url: string }).url
        : undefined;
    } catch {
      await new Promise((done) => setTimeout(done, 300));
    }
  }
  return undefined;
}

/** The branch and folder of the code, for the line on the page. */
async function from(): Promise<string> {
  const branch = await promisify(execFile)("git", [
    ...["-C", TREE, "rev-parse", "--abbrev-ref", "HEAD"],
  ]).then(
    ({ stdout }) => `${stdout.trim()}, `,
    () => "",
  );
  return `${branch}${TREE.replace(/\/$/, "").replace(homedir(), "~")}`;
}

export function workstationDev(options: Options): Plugin {
  return {
    name: "workstation-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!opensPage(req)) return next();
        const go = (location: string) => {
          res.writeHead(302, { location, "cache-control": "no-store" });
          res.end();
        };
        // By one name only: at 127.0.0.1 a browser would send the sign-in of the Workstation in use here as well.
        if (req.headers.host !== options.host)
          return go(`http://${options.host}${req.url ?? "/"}`);
        if (req.headers["sec-fetch-site"] === "cross-site") {
          res.writeHead(200, {
            "content-type": "text/html",
            "cache-control": "no-store",
          });
          return res.end(OPEN_AGAIN);
        }
        if (req.url === AGAIN) return go("/");
        // One that just failed says why on the page, and is not tried again and again.
        const failed = /[?&]login=/.test(req.url ?? "");
        const link = failed
          ? undefined
          : await signIn(options, req.headers.cookie);
        return link === undefined ? next() : go(link);
      });
    },
    async transformIndexHtml(html, { path }) {
      if (path !== "/index.html") return html;
      const icon = (await readFile(ICON, "utf8")).replace(
        /#[0-9a-f]{6}/g,
        COLOUR,
      );
      return {
        html: html
          .replace(/<title>.*<\/title>/, "<title>Workstation Dev</title>")
          .replace(
            'href="/favicon.svg"',
            `href="data:image/svg+xml,${encodeURIComponent(icon)}"`,
          ),
        tags: [
          {
            tag: "meta",
            attrs: { name: "workstation-dev", content: await from() },
          },
        ],
      };
    },
  };
}
