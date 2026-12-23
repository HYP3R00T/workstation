// The video studio's library as pure functions: each takes the library and returns a new one, or throws a
// `VideoError` that the routes and tools answer with. The one writer is core/index.ts, which saves the result.

import { checked, type Piece } from "./cut.ts";

export type Version = {
  /** 1 is the original; each new version is one more. */
  n: number;
  /** Absolute path of its file. */
  path: string;
  /** What changed from the version before, as whoever made it said. */
  summary?: string;
  by: "owner" | "agent";
  createdAt: number;
  /** In seconds, when ffprobe could tell. */
  duration?: number;
};

export type Note = {
  id: string;
  /** The version it was written on. */
  version: number;
  /** Seconds into that version. */
  at: number;
  text: string;
  status: "open" | "done";
  /** The agent's word on it when it marked it done. */
  reply?: string;
  createdAt: number;
};

export type Video = {
  id: string;
  title: string;
  status: "editing" | "done";
  versions: Version[];
  notes: Note[];
  /** What is kept of the last version, while the next is cut from it. */
  cut?: { version: number; pieces: Piece[] };
  createdAt: number;
};

export type Library = { videos: Video[] };

export const EMPTY: Library = { videos: [] };

export class VideoError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A short, readable ID from a title: "My trip!" is "my-trip", made unique against those taken. */
export function slug(title: string, taken: readonly string[]): string {
  const base =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "video";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}

export function find(library: Library, id: string): Video {
  const video = library.videos.find((item) => item.id === id);
  if (video === undefined)
    throw new VideoError(404, `There is no video ${id}.`);
  return video;
}

function replace(library: Library, video: Video): Library {
  return {
    videos: library.videos.map((item) => (item.id === video.id ? video : item)),
  };
}

export function latest(video: Video): Version {
  const last = video.versions.at(-1);
  if (last === undefined)
    throw new VideoError(500, `${video.title} has no versions.`);
  return last;
}

export function addVideo(
  library: Library,
  input: { title: string; path: string; duration?: number | undefined },
  now: number,
): { library: Library; video: Video } {
  const title = input.title.trim();
  if (title === "") throw new VideoError(400, "A video needs a title.");
  if (library.videos.some((item) => item.versions[0]?.path === input.path))
    throw new VideoError(409, "That file is already in the library.");
  const video: Video = {
    id: slug(
      title,
      library.videos.map((item) => item.id),
    ),
    title,
    status: "editing",
    versions: [
      {
        n: 1,
        path: input.path,
        by: "owner",
        createdAt: now,
        ...(input.duration === undefined ? {} : { duration: input.duration }),
      },
    ],
    notes: [],
    createdAt: now,
  };
  return { library: { videos: [...library.videos, video] }, video };
}

export function addVersion(
  library: Library,
  input: {
    video: string;
    path: string;
    summary?: string | undefined;
    by: Version["by"];
    duration?: number | undefined;
  },
  now: number,
): { library: Library; version: Version } {
  const video = find(library, input.video);
  if (video.status === "done")
    throw new VideoError(
      409,
      `${video.title} is finished; it takes no new versions.`,
    );
  if (video.versions.some((item) => item.path === input.path))
    throw new VideoError(409, "That file is already one of its versions.");
  const version: Version = {
    n: latest(video).n + 1,
    path: input.path,
    by: input.by,
    createdAt: now,
    ...(input.summary === undefined || input.summary.trim() === ""
      ? {}
      : { summary: input.summary.trim() }),
    ...(input.duration === undefined ? {} : { duration: input.duration }),
  };
  return {
    library: replace(library, {
      ...video,
      versions: [...video.versions, version],
    }),
    version,
  };
}

export function addNote(
  library: Library,
  input: { video: string; version: number; at: number; text: string },
  id: string,
  now: number,
): { library: Library; note: Note } {
  const video = find(library, input.video);
  const text = input.text.trim();
  if (text === "") throw new VideoError(400, "A note needs some text.");
  if (!video.versions.some((item) => item.n === input.version))
    throw new VideoError(
      404,
      `${video.title} has no version ${input.version}.`,
    );
  if (!Number.isFinite(input.at) || input.at < 0)
    throw new VideoError(400, "A note's time is seconds from the start.");
  const note: Note = {
    id,
    version: input.version,
    at: Math.round(input.at * 10) / 10,
    text,
    status: "open",
    createdAt: now,
  };
  const notes = [...video.notes, note].sort(
    (a, b) => a.version - b.version || a.at - b.at,
  );
  return { library: replace(library, { ...video, notes }), note };
}

export function setNote(
  library: Library,
  input: {
    video: string;
    note: string;
    status?: Note["status"];
    reply?: string | undefined;
    text?: string;
  },
): { library: Library; note: Note } {
  const video = find(library, input.video);
  const old = video.notes.find((item) => item.id === input.note);
  if (old === undefined)
    throw new VideoError(404, `There is no note ${input.note}.`);
  const note: Note = {
    ...old,
    ...(input.status === undefined ? {} : { status: input.status }),
    ...(input.text === undefined || input.text.trim() === ""
      ? {}
      : { text: input.text.trim() }),
    ...(input.reply === undefined || input.reply.trim() === ""
      ? {}
      : { reply: input.reply.trim() }),
  };
  return {
    library: replace(library, {
      ...video,
      notes: video.notes.map((item) => (item.id === note.id ? note : item)),
    }),
    note,
  };
}

export function removeNote(
  library: Library,
  input: { video: string; note: string },
): Library {
  const video = find(library, input.video);
  if (!video.notes.some((item) => item.id === input.note))
    throw new VideoError(404, `There is no note ${input.note}.`);
  return replace(library, {
    ...video,
    notes: video.notes.filter((item) => item.id !== input.note),
  });
}

/** Sets what is kept of the last version; no pieces takes the cut away. */
export function setCut(
  library: Library,
  id: string,
  pieces: readonly Piece[],
): { library: Library; video: Video } {
  const { cut: _, ...video } = find(library, id);
  const { n, duration } = latest(video);
  if (video.status === "done")
    throw new VideoError(409, `${video.title} is finished.`);
  if (duration === undefined)
    throw new VideoError(
      400,
      "Its length is not known, so it cannot be cut. Is ffprobe installed?",
    );
  const next: Video =
    pieces.length === 0
      ? video
      : { ...video, cut: { version: n, pieces: kept(pieces, duration) } };
  return { library: replace(library, next), video: next };
}

function kept(pieces: readonly Piece[], duration: number): Piece[] {
  try {
    return checked(pieces, duration);
  } catch (error) {
    throw new VideoError(
      400,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** The cut of the last version, if there is one. */
export const cutOf = (video: Video): Piece[] | undefined =>
  video.cut?.version === latest(video).n ? video.cut.pieces : undefined;

/** The open notes, oldest version first: what the next version should answer. */
export function openNotes(video: Video): Note[] {
  return video.notes.filter((item) => item.status === "open");
}

/**
 * The versions a finished video no longer needs: every one between the original and the last. The original and the
 * final output are kept, as the owner decided.
 */
export function between(video: Video): Version[] {
  return video.versions.slice(1, -1);
}

/** Marks the video done and drops the versions between from the library; the caller removes their files. */
export function finish(
  library: Library,
  id: string,
): { library: Library; removed: Version[] } {
  const video = find(library, id);
  const removed = between(video);
  const gone = new Set(removed.map((item) => item.n));
  return {
    library: replace(library, {
      ...video,
      status: "done",
      versions: video.versions.filter((item) => !gone.has(item.n)),
      notes: video.notes.filter((item) => !gone.has(item.version)),
    }),
    removed,
  };
}

/** Where version `n` goes: a renders folder beside the original, so the studio's own folder never holds media. */
export function renderPath(video: Video, n: number): string {
  const original = video.versions[0]?.path ?? "";
  const cut = original.lastIndexOf("/");
  const folder = cut < 0 ? "." : original.slice(0, cut);
  const name = original.slice(cut + 1);
  const dot = name.lastIndexOf(".");
  return `${folder}/renders/${video.id}-v${n}${dot > 0 ? name.slice(dot) : ".mp4"}`;
}

/** The message that asks the agent for the next version, from the open notes. */
export function requestText(video: Video): string {
  const current = latest(video);
  const notes = openNotes(video);
  const time = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = (seconds - m * 60).toFixed(1).padStart(4, "0");
    return `${m}:${s}`;
  };
  return [
    `Make version ${current.n + 1} of "${video.title}" (video id ${video.id}) from version ${current.n}: ${current.path}`,
    "",
    notes.length === 0
      ? "There are no open notes."
      : `The owner's open notes (version, time, note id):`,
    ...notes.map(
      (note) =>
        `- v${note.version} at ${time(note.at)} [${note.id}]: ${note.text}`,
    ),
    "",
    `Work with ffmpeg in the shell. Write the new version to ${renderPath(video, current.n + 1)}, making its folder if needed. Never change or delete the original or an earlier version. Then call video_add_version with the new file and a one-line summary, and video_resolve_note for each note you answered, saying what you did. If a note is unclear, ask with ask_human.`,
  ].join("\n");
}
