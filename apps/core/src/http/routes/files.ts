// Folders and files on the owner's computer: browsing, picking and reading them.

import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import {
  OpenPicker,
  type PickedPaths,
  type PickerInfo,
  SetWorkspaceFolders,
} from "@workstation/protocol";
import { listFolders } from "../../conversation/folder-picker.ts";
import { RequestError } from "../../shared/errors.ts";
import { type Api, SENT } from "../router.ts";

/** What `GET /api/files/media` sends, by extension. */
const MEDIA_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
};

export function filesRoutes({ on, options }: Api): void {
  const { conversation, log } = options;
  on("GET", "/api/folders", (c) =>
    listFolders(c.query("path"), c.flag("files"), c.flag("hidden")),
  );
  on("GET", "/api/workspace-folders", () =>
    conversation.folders.workspaceFolders(),
  );
  on("PUT", "/api/workspace-folders", async (c) =>
    conversation.folders.setWorkspaceFolders(await c.body(SetWorkspaceFolders)),
  );
  on(
    "GET",
    "/api/picker",
    () => ({ available: options.picker !== undefined }) satisfies PickerInfo,
  );
  /** One system file picker at a time. */
  let picking = false;
  on("POST", "/api/picker", async (c) => {
    const input = await c.body(OpenPicker);
    if (options.picker === undefined)
      throw new RequestError(
        501,
        "This computer has no file picker Core can open.",
      );
    if (picking)
      throw new RequestError(409, "The file picker is already open.");
    picking = true;
    try {
      const paths = await options.picker.pick({
        kind: input.kind,
        title: input.kind === "folder" ? "Choose a folder" : "Add files",
        start: input.start,
      });
      return { paths } satisfies PickedPaths;
    } catch (error) {
      log.warn("file picker failed", { error: String(error) });
      throw new RequestError(500, "The file picker could not be opened.");
    } finally {
      picking = false;
    }
  });
  on("GET", "/api/paths", (c) =>
    conversation.folders.projectPaths(c.place(), c.query("query") ?? ""),
  );
  on("GET", "/api/files", (c) =>
    conversation.folders.projectFile(c.place(), c.query("path") ?? ""),
  );
  // An HTML file is shown in a frame of the viewer: its own page, with a policy that keeps it apart. Scripts run only
  // when asked for, and even then it has no origin, no network and no access to the app.
  on("GET", "/api/files/raw", async (c) => {
    const real = await conversation.folders.projectFileRealPath(
      c.place(),
      c.query("path") ?? "",
    );
    if (!/\.html?$/i.test(real))
      throw new RequestError(415, "Only an HTML file is sent as a page.");
    if ((await stat(real)).size > 5 * 1024 * 1024)
      throw new RequestError(413, "That page is too large to show.");
    const scripts = c.flag("scripts");
    return c.send("text/html; charset=utf-8", await readFile(real), {
      "x-frame-options": "SAMEORIGIN",
      "content-security-policy": `${scripts ? "sandbox allow-scripts" : "sandbox"}; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'${scripts ? "; script-src 'unsafe-inline'" : ""}`,
    });
  });
  // A video, sound, picture or PDF in a project's folders, for the viewer or a studio's screen: sent in the ranges
  // the browser asks for, so a long video plays and seeks without being read whole.
  on("GET", "/api/files/media", async (c) => {
    const { req, res } = c;
    const real = await conversation.folders.projectFileRealPath(
      c.place(),
      c.query("path") ?? "",
    );
    const type = MEDIA_TYPES[extname(real).toLowerCase()];
    if (type === undefined)
      throw new RequestError(
        415,
        "Only video, sound, pictures and PDF files are sent.",
      );
    const size = (await stat(real)).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    let start = 0;
    let end = size - 1;
    if (range !== null) {
      if (range[1] === "" && range[2] !== "")
        start = Math.max(0, size - Number(range[2]));
      else {
        start = Number(range[1] || 0);
        if (range[2] !== "") end = Math.min(end, Number(range[2]));
      }
      if (start > end || start >= size) {
        res.writeHead(416, { "content-range": `bytes */${size}` });
        res.end();
        return SENT;
      }
    }
    res.writeHead(range === null ? 200 : 206, {
      "content-type": type,
      "content-length": end - start + 1,
      "accept-ranges": "bytes",
      "cache-control": "no-store",
      // The viewer shows a PDF in a frame of the app itself.
      ...(type === "application/pdf"
        ? {
            "x-frame-options": "SAMEORIGIN",
            "content-security-policy": "frame-ancestors 'self'",
          }
        : {}),
      ...(range === null
        ? {}
        : { "content-range": `bytes ${start}-${end}/${size}` }),
    });
    if (size === 0) {
      res.end();
      return SENT;
    }
    const stream = createReadStream(real, { start, end });
    stream.on("error", () => res.destroy());
    stream.pipe(res);
    return SENT;
  });
}
