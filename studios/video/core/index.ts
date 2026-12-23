// The video studio's Core part: the library (videos, their versions and the owner's notes), the routes its screens
// use, and the tools its agent uses. The library is saved whole after every change, by this one writer. Each version
// of a video gets its own conversation (key `<video>/v<n>`), so the notes on version 2 start clean.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, realpath, rename, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import type { StudioContext, StudioRequest } from "@workstation/studio-api";
import { ffmpegArgs, lengthOf, type Piece, secondsDone } from "./cut.ts";
import {
  addNote,
  addVersion,
  addVideo,
  between,
  cutOf,
  EMPTY,
  find,
  finish,
  type Library,
  latest,
  openNotes,
  removeNote,
  renderPath,
  requestText,
  setCut,
  setNote,
  type Version,
  VideoError,
} from "./state.ts";

const FILE = "library";

/** The length of a media file in seconds, when ffprobe is installed and can read it. */
function probe(path: string): Promise<number | undefined> {
  return new Promise((done) => {
    execFile(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=nw=1:nk=1",
        path,
      ],
      { timeout: 15_000 },
      (error, stdout) => {
        const seconds = Number(stdout.trim());
        done(error === null && Number.isFinite(seconds) ? seconds : undefined);
      },
    );
  });
}

/** Whether a media file has sound. */
const hasSound = (path: string): Promise<boolean> =>
  new Promise((done, fail) => {
    execFile(
      "ffprobe",
      [
        ...["-v", "error", "-select_streams", "a"],
        ...["-show_entries", "stream=index", "-of", "csv=p=0", path],
      ],
      { timeout: 15_000 },
      (error, stdout) =>
        error === null
          ? done(stdout.trim() !== "")
          : fail(new Error(`${path} could not be read: ${error.message}`)),
    );
  });

/** Runs ffmpeg and tells how many seconds are written. */
const ffmpeg = (
  args: string[],
  signal: AbortSignal,
  onSeconds: (seconds: number) => void,
): Promise<void> =>
  new Promise((done, fail) => {
    const run = spawn("ffmpeg", args, {
      signal,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let said = "";
    run.stdout.setEncoding("utf8").on("data", (text: string) => {
      const seconds = secondsDone(text);
      if (seconds !== undefined) onSeconds(seconds);
    });
    run.stderr.setEncoding("utf8").on("data", (text: string) => {
      said = (said + text).slice(-2000);
    });
    run.on("error", fail);
    run.on("close", (code) =>
      code === 0
        ? done()
        : fail(new Error(said.trim() || `ffmpeg ended with ${code}.`)),
    );
  });

export default function activate(ctx: StudioContext) {
  let queue: Promise<unknown> = Promise.resolve();
  /** Runs one change at a time: read, change, save, tell the screens. */
  const change = <T>(
    apply: (
      library: Library,
    ) =>
      | Promise<{ library: Library; result: T }>
      | { library: Library; result: T },
  ) => {
    const next = queue.then(async () => {
      const { library, result } = await apply(
        await ctx.storage.read<Library>(FILE, EMPTY),
      );
      await ctx.storage.write(FILE, library);
      ctx.events.emit("changed");
      return result;
    });
    queue = next.catch(() => undefined);
    return next;
  };
  const read = () => ctx.storage.read<Library>(FILE, EMPTY);

  /** A media file the owner or agent named: absolute, existing, and a file. */
  const checkFile = async (path: unknown, base?: string): Promise<string> => {
    if (typeof path !== "string" || path.trim() === "")
      throw new VideoError(400, "Name the file by its path.");
    const full = isAbsolute(path.trim())
      ? path.trim()
      : resolve(base ?? ctx.project.folders[0] ?? ctx.folder, path.trim());
    const info = await stat(full).catch(() => undefined);
    if (info?.isFile() !== true)
      throw new VideoError(404, `There is no file at ${full}.`);
    const real = await realpath(full);
    const folders = await Promise.all(
      ctx.project.folders.map((folder) => realpath(folder).catch(() => folder)),
    );
    // The screens can play only what is in the project's folders, so a video elsewhere is refused with the way in.
    if (
      !folders.some(
        (folder) => real === folder || real.startsWith(`${folder}${sep}`),
      )
    )
      throw new VideoError(
        400,
        `${full} is outside the Video studio project's folders. Add its folder to the project in its settings first.`,
      );
    return real;
  };

  /** A route's answer: what it returned, or the error's status and message. */
  const route =
    <T>(handler: (request: StudioRequest) => Promise<T>) =>
    async (request: StudioRequest) => {
      try {
        return (await handler(request)) as unknown as Record<string, unknown>;
      } catch (error) {
        if (error instanceof VideoError)
          return { status: error.status, body: { error: error.message } };
        throw error;
      }
    };
  const body = (request: StudioRequest) =>
    (request.body ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");

  ctx.routes.get(
    "/library",
    route(async () => read()),
  );

  ctx.routes.post(
    "/videos",
    route(async (request) => {
      const input = body(request);
      const path = await checkFile(input.path);
      const duration = await probe(path);
      return change((library) => {
        const made = addVideo(
          library,
          { title: text(input.title), path, duration },
          Date.now(),
        );
        return { library: made.library, result: made.video };
      });
    }),
  );

  ctx.routes.put(
    "/notes",
    route(async (request) => {
      const input = body(request);
      return change((library) => {
        const made = setNote(library, {
          video: text(input.video),
          note: text(input.note),
          ...(input.status === "open" || input.status === "done"
            ? { status: input.status }
            : {}),
          ...(typeof input.text === "string" ? { text: input.text } : {}),
        });
        return { library: made.library, result: made.note };
      });
    }),
  );

  ctx.routes.post(
    "/notes/remove",
    route(async (request) => {
      const input = body(request);
      return change((library) => ({
        library: removeNote(library, {
          video: text(input.video),
          note: text(input.note),
        }),
        result: { ok: true },
      }));
    }),
  );

  /** Sends the open notes to the agent, in the conversation of the version they ask to change. */
  ctx.routes.post(
    "/send",
    route(async (request) => {
      const video = find(await read(), text(body(request).video));
      if (openNotes(video).length === 0)
        throw new VideoError(400, "There are no open notes to send.");
      const current = latest(video);
      return ctx.conversations.send(
        `${video.id}/v${current.n}`,
        requestText(video),
        {
          title: `${video.title}: version ${current.n + 1}`,
        },
      );
    }),
  );

  ctx.routes.get(
    "/conversations",
    route(async () => ctx.conversations.list()),
  );

  /** What finishing would remove (`remove` false), or finishes and removes it (`remove` true). */
  ctx.routes.post(
    "/finish",
    route(async (request) => {
      const input = body(request);
      const id = text(input.video);
      if (input.remove !== true) {
        const video = find(await read(), id);
        return {
          remove: between(video).map((item) => ({
            n: item.n,
            path: item.path,
          })),
        };
      }
      const removed = await change((library) => {
        const done = finish(library, id);
        return { library: done.library, result: done.removed };
      });
      const failed: string[] = [];
      for (const version of removed)
        await rm(version.path, { force: true }).catch(() =>
          failed.push(version.path),
        );
      return { removed: removed.map((item) => item.path), failed };
    }),
  );

  const answer = (value: unknown) => JSON.stringify(value, null, 2);
  const refuse = (error: unknown) => ({
    text: error instanceof Error ? error.message : String(error),
    isError: true,
  });

  ctx.tools.register<Record<string, never>>({
    name: "list_videos",
    label: "List videos",
    description:
      "Lists the videos in the video studio: each one's id, title, status, versions (number, file, summary) and how many notes are open.",
    parameters: { type: "object", properties: {} },
    run: async () => {
      const library = await read();
      return answer(
        library.videos.map((video) => ({
          id: video.id,
          title: video.title,
          status: video.status,
          versions: video.versions.map(({ n, path, summary, duration }) => ({
            n,
            path,
            summary,
            duration,
          })),
          openNotes: openNotes(video).length,
        })),
      );
    },
  });

  ctx.tools.register<{ video: string; all?: boolean }>({
    name: "notes",
    label: "Read notes",
    description:
      "The owner's notes on a video, each pinned to a version and a time in seconds: the open ones, or all with all=true.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "The video's id." },
        all: { type: "boolean", description: "Include notes already done." },
      },
      required: ["video"],
    },
    run: async (args) => {
      try {
        const video = find(await read(), args.video);
        return answer(args.all === true ? video.notes : openNotes(video));
      } catch (error) {
        return refuse(error);
      }
    },
  });

  ctx.tools.register<{ video: string; path: string; summary: string }>({
    name: "add_version",
    label: "Add a version",
    description:
      "Adds a file you made as the video's next version, so the owner can review it. Give its path and a one-line summary of what changed.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "The video's id." },
        path: {
          type: "string",
          description:
            "The new file, absolute or relative to the project's first folder.",
        },
        summary: {
          type: "string",
          description: "What changed from the version before, in one line.",
        },
      },
      required: ["video", "path", "summary"],
    },
    run: async (args) => {
      try {
        const path = await checkFile(args.path);
        const duration = await probe(path);
        const version = await change((library) => {
          const made = addVersion(
            library,
            {
              video: args.video,
              path,
              summary: args.summary,
              by: "agent",
              duration,
            },
            Date.now(),
          );
          return { library: made.library, result: made.version };
        });
        return `Added version ${version.n} of ${args.video}: ${path}`;
      } catch (error) {
        return refuse(error);
      }
    },
  });

  ctx.tools.register<{ video: string; note: string; reply: string }>({
    name: "resolve_note",
    label: "Resolve a note",
    description:
      "Marks one of the owner's notes done, with a short reply saying what you changed for it.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "The video's id." },
        note: { type: "string", description: "The note's id." },
        reply: {
          type: "string",
          description: "What you did about it, in a sentence.",
        },
      },
      required: ["video", "note", "reply"],
    },
    run: async (args) => {
      try {
        await change((library) => {
          const made = setNote(library, {
            video: args.video,
            note: args.note,
            status: "done",
            reply: args.reply,
          });
          return { library: made.library, result: made.note };
        });
        return `Note ${args.note} is done.`;
      } catch (error) {
        return refuse(error);
      }
    },
  });

  ctx.tools.register<{
    video: string;
    version?: number;
    at: number;
    text: string;
  }>({
    name: "add_note",
    label: "Add a note",
    description:
      "Pins a note to a moment of a video, as the owner does while watching: what should change there.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "The video's id." },
        version: { type: "number", description: "The last one if left out." },
        at: { type: "number", description: "Seconds from the start." },
        text: { type: "string", description: "What should change." },
      },
      required: ["video", "at", "text"],
    },
    action: { icon: "message-square-plus", palette: false },
    run: async (args) => {
      try {
        const note = await change((library) => {
          const made = addNote(
            library,
            {
              video: args.video,
              version: args.version ?? latest(find(library, args.video)).n,
              at: args.at,
              text: args.text,
            },
            randomUUID().slice(0, 8),
            Date.now(),
          );
          return { library: made.library, result: made.note };
        });
        return `Added note ${note.id} at ${note.at} s.`;
      } catch (error) {
        return refuse(error);
      }
    },
  });

  ctx.tools.register<{ video: string; pieces: Piece[] }>({
    name: "cut",
    label: "Cut",
    description:
      "Sets which pieces of the video's last version are kept, in their new order; the owner sees them on the timeline and can change them. No pieces takes the cut away. Nothing is made until `render`.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "The video's id." },
        pieces: {
          type: "array",
          description: "In seconds of the last version.",
          items: {
            type: "object",
            properties: {
              from: { type: "number" },
              to: { type: "number" },
            },
            required: ["from", "to"],
          },
        },
      },
      required: ["video", "pieces"],
    },
    action: { icon: "scissors", palette: false },
    run: async (args) => {
      try {
        const video = await change((library) => {
          const made = setCut(library, args.video, args.pieces);
          return { library: made.library, result: made.video };
        });
        const pieces = cutOf(video);
        return pieces === undefined
          ? "The cut is taken away."
          : `Keeps ${pieces.length} ${pieces.length === 1 ? "piece" : "pieces"}, ${lengthOf(pieces)} s in all.`;
      } catch (error) {
        return refuse(error);
      }
    },
  });

  ctx.jobs.register<
    { video: string; version: number; by?: Version["by"] },
    never
  >({
    name: "render",
    label: "Render",
    run: async ({ video: id, version: from, by = "owner" }, job) => {
      const video = find(await read(), id);
      const source = latest(video);
      // Cut off after it was added: there is nothing left to do.
      if (source.n !== from) return `Version ${source.n} is there.`;
      const pieces = cutOf(video);
      if (pieces === undefined) throw new Error("There is no cut to render.");
      const path = renderPath(video, source.n + 1).replace(/\.\w+$/, ".mp4");
      await mkdir(dirname(path), { recursive: true });
      if (
        await access(path).then(
          () => true,
          () => false,
        )
      )
        throw new Error(`There is a file ${path} already. Move it away first.`);
      const part = path.replace(/\.mp4$/, ".part.mp4");
      const length = lengthOf(pieces);
      try {
        await ffmpeg(
          ffmpegArgs(source.path, pieces, await hasSound(source.path), part),
          job.signal,
          (seconds) => job.progress(Math.min(1, seconds / length)),
        );
        await rename(part, path);
      } finally {
        await rm(part, { force: true });
      }
      const duration = await probe(path);
      const added = await change((library) => {
        const made = addVersion(
          library,
          {
            video: id,
            path,
            summary: `Cut from version ${source.n} to ${length} s`,
            by,
            duration,
          },
          Date.now(),
        );
        return { library: made.library, result: made.version };
      });
      return `Version ${added.n}`;
    },
  });

  ctx.tools.register<{ video: string }>({
    name: "render",
    label: "Render the cut",
    description:
      "Makes the video's next version from its cut, as a job the owner sees in Activity. The version is added when it is done.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "The video's id." },
      },
      required: ["video"],
    },
    action: { icon: "clapperboard", palette: false },
    run: async (args, { conversationId }) => {
      try {
        const video = find(await read(), args.video);
        if (cutOf(video) === undefined)
          throw new VideoError(400, "There is no cut to render.");
        const label = `Render of ${video.title}`;
        const busy = ctx.jobs
          .list()
          .some(
            (job) =>
              job.label === label &&
              (job.state === "running" || job.state === "waiting"),
          );
        if (busy) throw new VideoError(409, "It is being rendered already.");
        await ctx.jobs.start(
          "render",
          {
            video: video.id,
            version: latest(video).n,
            by: conversationId === undefined ? "owner" : "agent",
          },
          label,
        );
        return `Rendering version ${latest(video).n + 1}.`;
      } catch (error) {
        return refuse(error);
      }
    },
  });

  ctx.log("ready");
}
