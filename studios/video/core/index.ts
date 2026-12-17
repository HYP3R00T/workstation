// The video studio's Core part: the library (videos, their versions and the owner's notes), the routes its screens
// use, and the tools its agent uses. The library is saved whole after every change, by this one writer. Each version
// of a video gets its own conversation (key `<video>/v<n>`), so the notes on version 2 start clean.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpath, rm, stat } from "node:fs/promises";
import { isAbsolute, resolve, sep } from "node:path";
import type { StudioContext, StudioRequest } from "@workstation/studio-api";
import {
  addNote,
  addVersion,
  addVideo,
  between,
  EMPTY,
  find,
  finish,
  type Library,
  latest,
  openNotes,
  removeNote,
  requestText,
  setNote,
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

  ctx.routes.post(
    "/notes",
    route(async (request) => {
      const input = body(request);
      return change((library) => {
        const made = addNote(
          library,
          {
            video: text(input.video),
            version: Number(input.version),
            at: Number(input.at),
            text: text(input.text),
          },
          randomUUID().slice(0, 8),
          Date.now(),
        );
        return { library: made.library, result: made.note };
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

  ctx.log("ready");
}
