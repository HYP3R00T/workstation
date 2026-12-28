// A web page as a studio's screen: `"web": "site/index.html"`. The page keeps its HTML, styles and scripts; they are
// packed into the one script a frame runs, and what the page asks of its own server goes to the studio's routes
// (apps/web/src/studio-frame/page.ts puts it up).
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import type { Plugin } from "rolldown";
import { free, readOpen } from "../../../safety/fence/guard.ts";

const MOST_FILE = 15 * 1024 * 1024;

const TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".ogg": "audio/ogg",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const ELSEWHERE = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

/** The packed page, and what in it cannot work in a frame. */
export type Page = { entry: string; plugin: Plugin; notes: string[] };

class Files {
  readonly #root: string;
  readonly notes = new Set<string>();

  constructor(root: string) {
    this.#root = root;
  }

  /** The file an address in `from` means, or undefined for one elsewhere or missing. */
  async find(address: string, from: string): Promise<string | undefined> {
    if (
      address === "" ||
      address.startsWith("#") ||
      address.startsWith("data:")
    )
      return undefined;
    if (ELSEWHERE.test(address)) {
      if (/^(https?:)?\/\//.test(address))
        this.notes.add(
          `It loads ${address.split(/[?#]/)[0]} from the network, which a studio's screen cannot. Keep a copy in the studio's folder.`,
        );
      return undefined;
    }
    const path = decodeURIComponent(address.split(/[?#]/)[0] ?? "");
    // What stands at the top of a site may be kept in `public`, as Vite and others do.
    for (const base of path.startsWith("/")
      ? [this.#root, join(this.#root, "public")]
      : [from]) {
      const file = resolve(base, `./${path}`);
      if (
        file.startsWith(this.#root + sep) &&
        (await stat(file).catch(() => undefined))?.isFile() === true
      )
        return free(file);
    }
    this.notes.add(`It names ${address}, which is not there.`);
    return undefined;
  }

  /** A picture, font or sound as an address that needs no network. */
  async inline(address: string, from: string): Promise<string> {
    const file = await this.find(address, from);
    if (file === undefined) return address;
    const type = TYPES[extname(file).toLowerCase()];
    if (type === undefined) return address;
    if ((await stat(file)).size > MOST_FILE) {
      this.notes.add(
        `${address} is too large to pack: put it in the data folder and show it with ctx.mediaUrl.`,
      );
      return address;
    }
    return `data:${type};base64,${(await readFile(file)).toString("base64")}`;
  }

  /** A style sheet with what it imports and shows. */
  async css(
    text: string,
    from: string,
    seen: readonly string[] = [],
  ): Promise<string> {
    const imported = await swap(
      text,
      /@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?([^;]*);/g,
      async ([all, address = "", media = ""]) => {
        const file = await this.find(address, from);
        if (file === undefined || seen.includes(file))
          return ELSEWHERE.test(address) ? "" : all;
        const inner = await this.css(await readOpen(file), dirname(file), [
          ...seen,
          file,
        ]);
        return media.trim() === ""
          ? inner
          : `@media ${media.trim()} {\n${inner}\n}`;
      },
    );
    return swap(
      imported,
      /url\(\s*(["']?)([^"')]+)\1\s*\)/g,
      async ([, , address = ""]) =>
        `url("${await this.inline(address.trim(), from)}")`,
    );
  }
}

async function swap(
  text: string,
  pattern: RegExp,
  by: (match: RegExpMatchArray) => Promise<string>,
): Promise<string> {
  let out = "";
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    out += text.slice(at, match.index) + (await by(match));
    at = (match.index ?? 0) + match[0].length;
  }
  return out + text.slice(at);
}

const attribute = (attributes: string, name: string): string | undefined => {
  const found = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(attributes);
  return found?.[1] ?? found?.[2] ?? found?.[3];
};

/** Reads the page into a module whose default export puts it up. */
export async function readPage(folder: string, page: string): Promise<Page> {
  const path = join(folder, page);
  const from = dirname(path);
  const files = new Files(from);
  const scripts: string[] = [];
  const inline = new Map<string, string>();
  let styles = "";
  let html = (await readOpen(path)).replace(/<!--[\s\S]*?-->/g, "");
  html = await swap(
    html,
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
    async ([all, attributes = "", inside = ""]) => {
      const type = attribute(attributes, "type")?.toLowerCase() ?? "";
      const src = attribute(attributes, "src");
      const module = type === "module";
      if (!module && type !== "" && !/javascript/.test(type)) return all; // Data or a template.
      const file = src === undefined ? undefined : await files.find(src, from);
      if (src !== undefined && file === undefined) return "";
      if (module) {
        const name =
          file ?? `${from}${sep}inline-${scripts.length}.js?workstation-inline`;
        if (file === undefined) inline.set(name, inside);
        scripts.push(`{ load: () => import(${JSON.stringify(name)}) }`);
      } else
        scripts.push(
          `{ code: ${JSON.stringify(file === undefined ? inside : await readOpen(file))} }`,
        );
      return "";
    },
  );
  html = await swap(
    html,
    /<link\b([^>]*)>/gi,
    async ([all, attributes = ""]) => {
      const rel = attribute(attributes, "rel")?.toLowerCase() ?? "";
      if (rel !== "stylesheet")
        return /preload|preconnect|icon|manifest|dns-prefetch/.test(rel)
          ? ""
          : all;
      const file = await files.find(attribute(attributes, "href") ?? "", from);
      if (file !== undefined)
        styles += `${await files.css(await readOpen(file), dirname(file))}\n`;
      return "";
    },
  );
  html = await swap(
    html,
    /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi,
    async ([, inside = ""]) => {
      styles += `${await files.css(inside, from)}\n`;
      return "";
    },
  );
  html = await swap(
    html,
    /(<(?:img|source|video|audio|image|use|input)\b[^>]*?\s(?:src|poster|href|xlink:href)\s*=\s*)("([^"]*)"|'([^']*)')/gi,
    async ([, before = "", , double, single]) =>
      `${before}"${await files.inline(double ?? single ?? "", from)}"`,
  );
  if (/\son[a-z]+\s*=\s*["']/i.test(html))
    files.notes.add(
      'It has handlers in its HTML, such as onclick="…", which a studio\'s screen does not run. Add them with addEventListener.',
    );
  if (/<a\b[^>]*\shref\s*=\s*["'](?![a-z]+:|\/\/|#)[^"']+["']/i.test(html))
    files.notes.add(
      "It links to other pages of the site. A studio's screen is one page: show the others in it, or follow them in a script.",
    );
  const entry = `
const page = { html: ${JSON.stringify(html)}, css: ${JSON.stringify(styles)}, scripts: [${scripts.join(", ")}] };
export default (ctx) => __workstationShared["@workstation/page"].putUp(ctx, page);
`;
  return {
    entry,
    plugin: pagePlugin(entry, inline, files),
    notes: [...files.notes],
  };
}

export const PAGE_ENTRY = "workstation-page.js";

/** Gives the bundler the page's module, its inline scripts, and its styles and pictures as scripts import them. */
function pagePlugin(
  entry: string,
  inline: ReadonlyMap<string, string>,
  files: Files,
): Plugin {
  return {
    name: "page",
    resolveId: (id) => (id === PAGE_ENTRY || inline.has(id) ? id : null),
    load: async (id) => {
      if (id === PAGE_ENTRY) return entry;
      const own = inline.get(id);
      if (own !== undefined) return own;
      const path = id.replace(/\?.*$/, "");
      if (path.endsWith(".css"))
        return {
          code: `__workstationShared["@workstation/page"].addCss(${JSON.stringify(await files.css(await readOpen(path), dirname(path)))}); export default {};`,
          moduleType: "js",
        };
      if (TYPES[extname(path).toLowerCase()] !== undefined)
        return {
          code: `export default ${JSON.stringify(await files.inline(path.slice(dirname(path).length + 1), dirname(path)))};`,
          moduleType: "js",
        };
      return null;
    },
  };
}
