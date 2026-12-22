// Which files the viewer can show, and how to tell a mention of one in a reply from other text.

export type FileKind =
  | "html"
  | "image"
  | "markdown"
  | "code"
  | "text"
  | "table"
  | "pdf"
  | "audio"
  | "video";

const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"]);
/** Kinds the browser itself plays or shows, from Core's media address. */
const MEDIA: Record<string, FileKind> = {
  pdf: "pdf",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
  ogg: "audio",
  flac: "audio",
  mp4: "video",
  m4v: "video",
  mov: "video",
  webm: "video",
  mkv: "video",
};
const CODE: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  css: "css",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  sql: "sql",
  xml: "xml",
  log: "text",
  txt: "text",
};

const extensionOf = (path: string): string =>
  (/\.([A-Za-z0-9]+)$/.exec(path)?.[1] ?? "").toLowerCase();

/** What the viewer would show a file as, or undefined when it cannot show it. */
export function kindOf(path: string): FileKind | undefined {
  const extension = extensionOf(path);
  if (extension === "html" || extension === "htm") return "html";
  if (IMAGES.has(extension)) return "image";
  if (extension === "md" || extension === "markdown") return "markdown";
  if (extension === "csv" || extension === "tsv") return "table";
  if (extension in MEDIA) return MEDIA[extension];
  if (extension in CODE) return extension === "txt" ? "text" : "code";
  return undefined;
}

/** The language a code file is highlighted as. */
export const languageOf = (path: string): string =>
  CODE[extensionOf(path)] ?? "text";

/** The file name at the end of a path. */
export const nameOf = (path: string): string =>
  path.split("/").filter(Boolean).at(-1) ?? path;

/**
 * Text that names a file the viewer can show: a plain path such as `brief.png` or `out/brief.html`, without a scheme,
 * spaces or a leading `..`. A link to a web page or to an anchor is not one.
 */
export function looksLikeFile(text: string): boolean {
  const value = text.trim();
  if (value === "" || value.length > 300) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("#")) return false;
  if (/\s/.test(value) || value.startsWith("//")) return false;
  if (value.split("/").includes("..")) return false;
  return kindOf(value.split(/[?#]/)[0] ?? value) !== undefined;
}

/** A link's address as the path of a file, without a query or anchor. */
export const pathOfLink = (href: string): string =>
  decodeURIComponent((href.split(/[?#]/)[0] ?? href).replace(/^\.\//, ""));
