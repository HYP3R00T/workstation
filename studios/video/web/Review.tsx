// One video's review: its versions, a player with the notes on its bar, the notes themselves, and the cut. "Send notes"
// hands the open notes to the agent in that version's conversation; its new version and its replies come back here.
import { Player, type PlayerHandle } from "@workstation/parts/player";
import { Button, Hint, IconButton, Textarea } from "@workstation/ui";
import { ArrowLeftIcon, FlagIcon, ScissorsIcon, SendIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { whole } from "../core/cut.ts";
import type { Video } from "../core/state.ts";
import { Cut } from "./Cut.tsx";
import { clock, ctx, errorText } from "./ctx.ts";
import { FinishDialog, NoteRow } from "./notes.tsx";

export function Review({ video }: { video: Video }) {
  const last = video.versions.at(-1)?.n ?? 1;
  const [shown, setShown] = useState(last);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  /** The piece of the cut that plays. */
  const [piece, showPiece] = useState(0);
  // Known at once: going to a time tells it before the screen is drawn again.
  const now = useRef(0);
  const setPiece = (index: number) => {
    now.current = index;
    showPiece(index);
  };
  const [draft, setDraft] = useState("");
  const [pinned, setPinned] = useState<number>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const player = useRef<PlayerHandle>(null);
  const problem = (reason: unknown) => setError(errorText(reason));
  // A new version arriving moves the view to it.
  useEffect(() => {
    setShown(last);
    setTime(0);
    now.current = 0;
    showPiece(0);
    setPinned(undefined);
  }, [last]);
  const version =
    video.versions.find((item) => item.n === shown) ?? video.versions.at(-1);
  const notes = video.notes.filter((note) => note.version === version?.n);
  const open = video.notes.filter((note) => note.status === "open").length;
  const finished = video.status === "done";
  const cut =
    !finished && version?.n === last && video.cut?.version === last
      ? video.cut.pieces
      : undefined;
  const duration = version?.duration ?? length;

  // "This" in a message is the moment on the screen, or the note at it.
  const second = Math.floor(pinned ?? time);
  const noted = notes.find((note) => Math.abs(note.at - time) < 0.5);
  const n = version?.n;
  const { id, title } = video;
  useEffect(() => {
    ctx.select({
      label: `${title} v${n} at ${clock(second).replace(/\.0$/, "")}`,
      detail: `video ${id}, version ${n}, at ${second} s${noted === undefined ? "" : `, note ${noted.id}: ${noted.text}`}`,
    });
  }, [id, title, n, second, noted]);

  const seek = (at: number) => {
    player.current?.pause();
    player.current?.seek(at);
  };
  /** While it plays a cut, what is left out is skipped, and the pieces play in their new order. */
  const played = (at: number) => {
    setTime(at);
    if (cut === undefined) return;
    const here = cut[now.current];
    if (here !== undefined && at >= here.from - 0.05 && at < here.to) return;
    const ended =
      here !== undefined &&
      at >= here.to &&
      at < here.to + 0.3 &&
      player.current?.playing() === true;
    if (!ended)
      return setPiece(cut.findIndex(({ from, to }) => at >= from && at < to));
    const next = cut[now.current + 1];
    if (next === undefined) return player.current?.pause();
    setPiece(now.current + 1);
    if (Math.abs(next.from - at) > 0.1) player.current?.seek(next.from);
  };
  const add = () => {
    if (version === undefined || draft.trim() === "") return;
    setError(undefined);
    void ctx.actions
      .run("add_note", {
        video: video.id,
        version: version.n,
        at: pinned ?? time,
        text: draft,
      })
      .then(() => {
        setDraft("");
        setPinned(undefined);
      })
      .catch(problem);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 px-4 pt-4 pb-2">
        <IconButton label="All videos" onClick={() => ctx.open("videos")}>
          <ArrowLeftIcon />
        </IconButton>
        <h1 className="min-w-0 flex-1 truncate font-medium text-lg">
          {video.title}
        </h1>
        {finished ? null : (
          <>
            {version?.n !== last ||
            cut !== undefined ||
            duration === 0 ? null : (
              <IconButton
                label="Cut"
                onClick={() =>
                  void ctx.actions
                    .run("cut", { video: video.id, pieces: whole(duration) })
                    .catch(problem)
                }
              >
                <ScissorsIcon />
              </IconButton>
            )}
            <Button
              size="sm"
              disabled={open === 0 || sending}
              onClick={() => {
                setSending(true);
                setError(undefined);
                void ctx.api
                  .post<{ id: number }>("/send", { video: video.id })
                  .then((sent) => ctx.openConversation(sent.id))
                  .catch(problem)
                  .finally(() => setSending(false));
              }}
            >
              <SendIcon />
              {open === 0
                ? "No open notes"
                : `Send ${open} ${open === 1 ? "note" : "notes"}`}
            </Button>
            <IconButton
              label="Finish the video"
              onClick={() => setFinishing(true)}
            >
              <FlagIcon />
            </IconButton>
          </>
        )}
      </header>
      <nav className="flex flex-wrap gap-1 px-4 pb-3" aria-label="Versions">
        {video.versions.map((item) => (
          <Hint
            key={item.n}
            label={item.summary ?? (item.n === 1 ? "The original" : undefined)}
            render={
              <Button
                size="sm"
                variant={item.n === version?.n ? "secondary" : "ghost"}
                onClick={() => setShown(item.n)}
              />
            }
          >
            v{item.n}
          </Hint>
        ))}
      </nav>
      {version?.summary === undefined ? null : (
        <p className="px-4 pb-2 text-muted-foreground text-sm">
          {version.summary}
        </p>
      )}
      <div className="@container min-h-0 flex-1 overflow-auto px-4 pb-4">
        <div className="flex flex-col gap-4 @3xl:flex-row">
          <div className="flex min-w-0 flex-[3] flex-col gap-2">
            {version === undefined ? null : (
              <Player
                ref={player}
                src={ctx.mediaUrl(version.path)}
                markers={notes.map((note) => ({
                  id: note.id,
                  at: note.at,
                  label: note.text,
                  color: note.status === "done" ? 6 : undefined,
                }))}
                onTime={played}
                onLength={setLength}
                className="[&_video]:max-h-[60vh]"
              />
            )}
            {cut === undefined ? null : (
              <Cut
                video={video.id}
                title={video.title}
                pieces={cut}
                duration={duration}
                time={time}
                playing={piece}
                onSeek={(index, at) => {
                  setPiece(index);
                  player.current?.seek(at);
                }}
                onProblem={problem}
              />
            )}
            <Hint
              label={version?.path}
              whenCut
              render={
                <p className="truncate font-mono text-muted-foreground text-xs" />
              }
            >
              {version?.path}
            </Hint>
          </div>
          <aside className="flex flex-[2] flex-col gap-2 @3xl:min-w-64">
            {finished ? null : (
              <Textarea
                aria-label="Note"
                placeholder={`A note at ${clock(pinned ?? time)}…`}
                value={draft}
                rows={2}
                onFocus={() => {
                  if (pinned !== undefined) return;
                  player.current?.pause();
                  setPinned(player.current?.time() ?? time);
                }}
                onBlur={() => draft === "" && setPinned(undefined)}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    add();
                  }
                  if (event.key === "Escape") {
                    setDraft("");
                    setPinned(undefined);
                  }
                }}
              />
            )}
            {error === undefined ? null : (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            {notes.length === 0 ? (
              <p className="px-2 py-4 text-muted-foreground text-sm">
                {finished
                  ? "No notes on this version."
                  : "Pause where something should change, and write a note."}
              </p>
            ) : (
              <ul className="flex flex-col">
                {notes.map((note) => (
                  <NoteRow
                    key={note.id}
                    video={video}
                    note={note}
                    current={note.id === noted?.id}
                    onSeek={seek}
                  />
                ))}
              </ul>
            )}
          </aside>
        </div>
      </div>
      <FinishDialog
        video={video}
        open={finishing}
        onClose={() => setFinishing(false)}
      />
    </div>
  );
}
