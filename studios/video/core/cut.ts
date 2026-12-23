// Cutting a version: the pieces of it that are kept, in their order, and the ffmpeg command that makes a file of them.
export type Piece = { from: number; to: number };

/** The shortest piece, in seconds. */
export const SHORTEST = 0.1;

const tidy = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** The pieces as they can be used: inside the version, none too short. Throws when none is left. */
export function checked(pieces: readonly Piece[], duration: number): Piece[] {
  const good = pieces
    .map(({ from, to }) => ({
      from: tidy(Math.max(0, Number(from))),
      to: tidy(Math.min(duration, Number(to))),
    }))
    .filter(({ from, to }) => to - from >= SHORTEST - 0.001);
  if (good.length === 0)
    throw new Error("Keep at least one piece of a tenth of a second or more.");
  return good;
}

export const whole = (duration: number): Piece[] => [{ from: 0, to: duration }];

export const lengthOf = (pieces: readonly Piece[]): number =>
  tidy(pieces.reduce((sum, { from, to }) => sum + to - from, 0));

/** Where each piece begins and ends in the result, one after the other. */
export function laid(
  pieces: readonly Piece[],
): { start: number; end: number }[] {
  let at = 0;
  return pieces.map(({ from, to }) => {
    const start = at;
    at = tidy(at + to - from);
    return { start, end: at };
  });
}

/** The piece that plays at a time of the result, and where in the version that is. */
export function sourceAt(
  pieces: readonly Piece[],
  time: number,
): { index: number; at: number } | undefined {
  const places = laid(pieces);
  const found = places.findIndex(({ end }) => time < end);
  const index = found === -1 ? pieces.length - 1 : found;
  const [piece, place] = [pieces[index], places[index]];
  if (piece === undefined || place === undefined) return undefined;
  return { index, at: Math.min(piece.to, piece.from + time - place.start) };
}

/** The piece under a time of the result as two; the same pieces when it is too near an end. */
export function split(pieces: readonly Piece[], time: number): Piece[] {
  const here = sourceAt(pieces, time);
  if (here === undefined) return [...pieces];
  const piece = pieces[here.index];
  if (
    piece === undefined ||
    here.at - piece.from < SHORTEST ||
    piece.to - here.at < SHORTEST
  )
    return [...pieces];
  const at = tidy(here.at);
  return pieces.toSpliced(
    here.index,
    1,
    { from: piece.from, to: at },
    { from: at, to: piece.to },
  );
}

/** A piece dragged on the timeline: made shorter or longer at an end, or put elsewhere in the order. */
export function dragged(
  pieces: readonly Piece[],
  index: number,
  to: { start: number; end: number },
  duration: number,
): Piece[] {
  const place = laid(pieces)[index];
  const piece = pieces[index];
  if (place === undefined || piece === undefined) return [...pieces];
  const head = to.start - place.start;
  const tail = to.end - place.end;
  if (Math.abs(head - tail) > 0.002) {
    const from = Math.min(Math.max(0, piece.from + head), piece.to - SHORTEST);
    const end = Math.max(
      Math.min(duration, piece.to + tail),
      piece.from + SHORTEST,
    );
    return pieces.with(
      index,
      Math.abs(head) > 0.002
        ? { from: tidy(from), to: piece.to }
        : { from: piece.from, to: tidy(end) },
    );
  }
  const middle = (to.start + to.end) / 2;
  const others = laid(pieces).toSpliced(index, 1);
  const before = others.filter(
    ({ start, end }) => (start + end) / 2 < middle,
  ).length;
  return pieces.toSpliced(index, 1).toSpliced(before, 0, piece);
}

/** The arguments with which ffmpeg writes the pieces of `input`, one after the other, to `output`. */
export function ffmpegArgs(
  input: string,
  pieces: readonly Piece[],
  sound: boolean,
  output: string,
): string[] {
  const parts = pieces.flatMap(({ from, to }, n) => [
    `[0:v:0]trim=start=${from}:end=${to},setpts=PTS-STARTPTS[v${n}]`,
    ...(sound
      ? [`[0:a:0]atrim=start=${from}:end=${to},asetpts=PTS-STARTPTS[a${n}]`]
      : []),
  ]);
  const joined = pieces.map((_, n) => `[v${n}]${sound ? `[a${n}]` : ""}`);
  const join = `${joined.join("")}concat=n=${pieces.length}:v=1:a=${sound ? 1 : 0}[v]${sound ? "[a]" : ""}`;
  return [
    ...["-hide_banner", "-loglevel", "error", "-nostdin", "-y"],
    ...["-progress", "pipe:1", "-i", input],
    ...["-filter_complex", [...parts, join].join(";"), "-map", "[v]"],
    ...(sound ? ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"] : []),
    ...["-c:v", "libx264", "-crf", "18", "-preset", "veryfast"],
    ...["-pix_fmt", "yuv420p", "-movflags", "+faststart", output],
  ];
}

/** How many seconds ffmpeg has written, from what it says as it works. */
export function secondsDone(said: string): number | undefined {
  const last = [...said.matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1];
  return last === undefined ? undefined : Number(last) / 1_000_000;
}
