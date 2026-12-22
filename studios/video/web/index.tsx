// The video studio's screens: the library, and one video's review: its versions, a player, and notes pinned to
// moments. "Send notes" hands the open notes to the agent in that version's conversation; the agent's new version and
// its replies to the notes come back here as they happen.
import type {
  StudioScreenProps,
  StudioWebContext,
  ToolCardProps,
} from "@workstation/studio-api";
import {
  Badge,
  Button,
  DialogShell,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
  IconButton,
  Input,
  Textarea,
} from "@workstation/ui";
import {
  ArrowLeftIcon,
  CheckIcon,
  CircleIcon,
  FilmIcon,
  FlagIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Library, Note, Video } from "../core/state.ts";

/** 75.3 seconds as 1:15.3. */
function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds - m * 60).toFixed(1).padStart(4, "0")}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The app's context for this studio, set once in `activate`; the screens read it when they draw. */
let ctx: StudioWebContext;

export default function activate(context: StudioWebContext) {
  ctx = context;
  ctx.screens.add({ id: "videos", title: "Videos", component: Videos });
  ctx.cards.tool("add_version", VersionCard);
}

/** The library, fetched again whenever the Core part says it changed. */
function useLibrary(): {
  library: Library | undefined;
  error: string | undefined;
} {
  const [library, setLibrary] = useState<Library>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const load = () =>
      void ctx.api
        .get<Library>("/library")
        .then((value) => {
          setLibrary(value);
          setError(undefined);
        })
        .catch((reason) => setError(errorText(reason)));
    load();
    return ctx.events.on((type) => {
      if (type === "changed") load();
    });
  }, []);
  return { library, error };
}

function AddVideo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Add a video"
      description="Its file must be in one of this project's folders; add the folder in the project's settings if it is not."
      submitLabel="Add"
      submitDisabled={title.trim() === "" || path.trim() === ""}
      busy={busy}
      {...(error === undefined ? {} : { error })}
      onSubmit={() => {
        setBusy(true);
        setError(undefined);
        void ctx.api
          .post<Video>("/videos", { title, path })
          .then((video) => {
            setTitle("");
            setPath("");
            onClose();
            ctx.open("videos", { video: video.id });
          })
          .catch((reason) => setError(errorText(reason)))
          .finally(() => setBusy(false));
      }}
    >
      <div className="flex flex-col gap-3">
        <Input
          aria-label="Title"
          placeholder="Title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Input
          aria-label="File"
          placeholder="/path/to/video.mp4"
          className="font-mono"
          value={path}
          onChange={(event) => setPath(event.target.value)}
        />
      </div>
    </DialogShell>
  );
}

function LibraryView({ library }: { library: Library }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 px-6 pt-5 pb-3">
        <h1 className="flex-1 font-medium text-lg">Videos</h1>
        <IconButton label="Add a video" onClick={() => setAdding(true)}>
          <PlusIcon />
        </IconButton>
      </header>
      {library.videos.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FilmIcon />
            </EmptyMedia>
            <EmptyTitle>No videos yet</EmptyTitle>
            <EmptyDescription>
              Add a video, pin notes to its moments, and the agent makes the
              next version.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setAdding(true)}>Add a video</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1 px-4 pb-6">
          {library.videos.map((video) => {
            const open = video.notes.filter(
              (note) => note.status === "open",
            ).length;
            return (
              <li key={video.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted/60"
                  onClick={() => ctx.open("videos", { video: video.id })}
                >
                  <FilmIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{video.title}</span>
                  {open > 0 ? (
                    <Badge variant="secondary">{open} open</Badge>
                  ) : null}
                  <span className="text-muted-foreground text-xs tabular-nums">
                    v{video.versions.at(-1)?.n}
                  </span>
                  {video.status === "done" ? (
                    <CheckIcon
                      aria-label="Finished"
                      className="size-4 text-primary"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <AddVideo open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function NoteRow({
  video,
  note,
  current,
  onSeek,
}: {
  video: Video;
  note: Note;
  current: boolean;
  onSeek: (at: number) => void;
}) {
  const done = note.status === "done";
  return (
    <li
      className={`group flex gap-2 rounded-lg px-2 py-2 ${current ? "bg-muted/60" : ""}`}
    >
      <button
        type="button"
        aria-label={done ? "Open it again" : "Mark it done"}
        className="mt-0.5 text-muted-foreground hover:text-foreground"
        onClick={() =>
          void ctx.api.put("/notes", {
            video: video.id,
            note: note.id,
            status: done ? "open" : "done",
          })
        }
      >
        {done ? (
          <CheckIcon className="size-4 text-primary" />
        ) : (
          <CircleIcon className="size-4" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className="font-mono text-primary text-xs tabular-nums hover:underline"
          onClick={() => onSeek(note.at)}
        >
          {clock(note.at)}
        </button>
        <p
          className={`whitespace-pre-wrap text-sm ${done ? "text-muted-foreground line-through" : ""}`}
        >
          {note.text}
        </p>
        {note.reply === undefined ? null : (
          <p className="mt-1 text-muted-foreground text-xs">
            Agent: {note.reply}
          </p>
        )}
      </div>
      <IconButton
        danger
        label="Delete the note"
        className="opacity-0 group-hover:opacity-100"
        onClick={() =>
          void ctx.api.post("/notes/remove", {
            video: video.id,
            note: note.id,
          })
        }
      >
        <Trash2Icon />
      </IconButton>
    </li>
  );
}

function FinishDialog({
  video,
  open,
  onClose,
}: {
  video: Video;
  open: boolean;
  onClose: () => void;
}) {
  const [remove, setRemove] = useState<{ n: number; path: string }[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!open) return;
    setRemove(undefined);
    void ctx.api
      .post<{ remove: { n: number; path: string }[] }>("/finish", {
        video: video.id,
      })
      .then((value) => setRemove(value.remove))
      .catch((reason) => setError(errorText(reason)));
  }, [open, video.id]);
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title={`Finish ${video.title}`}
      description="The original and the last version are kept. The versions between, and their notes, are deleted."
      submitLabel="Finish"
      destructive={(remove?.length ?? 0) > 0}
      submitDisabled={remove === undefined}
      busy={busy}
      {...(error === undefined ? {} : { error })}
      onSubmit={() => {
        setBusy(true);
        void ctx.api
          .post<{ failed: string[] }>("/finish", {
            video: video.id,
            remove: true,
          })
          .then((value) => {
            if (value.failed.length > 0)
              setError(`Could not delete ${value.failed.join(", ")}`);
            else onClose();
          })
          .catch((reason) => setError(errorText(reason)))
          .finally(() => setBusy(false));
      }}
    >
      {remove === undefined ? null : remove.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          There is nothing between to delete.
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {remove.map((item) => (
            <li key={item.n} className="truncate font-mono text-xs">
              v{item.n}: {item.path}
            </li>
          ))}
        </ul>
      )}
    </DialogShell>
  );
}

function Review({ video }: { video: Video }) {
  const last = video.versions.at(-1)?.n ?? 1;
  const [shown, setShown] = useState(last);
  const [time, setTime] = useState(0);
  const [draft, setDraft] = useState("");
  const [pinned, setPinned] = useState<number>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  // A new version arriving moves the view to it.
  useEffect(() => setShown(last), [last]);
  const version =
    video.versions.find((item) => item.n === shown) ?? video.versions.at(-1);
  const notes = video.notes.filter((note) => note.version === version?.n);
  const open = video.notes.filter((note) => note.status === "open").length;
  const seek = useCallback((at: number) => {
    const element = player.current;
    if (element === null) return;
    element.currentTime = at;
    element.pause();
  }, []);
  const add = () => {
    if (version === undefined || draft.trim() === "") return;
    setError(undefined);
    void ctx.api
      .post("/notes", {
        video: video.id,
        version: version.n,
        at: pinned ?? time,
        text: draft,
      })
      .then(() => {
        setDraft("");
        setPinned(undefined);
      })
      .catch((reason) => setError(errorText(reason)));
  };
  const finished = video.status === "done";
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
            <Button
              size="sm"
              disabled={open === 0 || sending}
              onClick={() => {
                setSending(true);
                setError(undefined);
                void ctx.api
                  .post<{ id: number }>("/send", { video: video.id })
                  .then((sent) => ctx.openConversation(sent.id))
                  .catch((reason) => setError(errorText(reason)))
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
              <video
                key={version.path}
                ref={player}
                src={ctx.mediaUrl(version.path)}
                controls
                className="aspect-video w-full rounded-lg bg-black"
                onTimeUpdate={(event) =>
                  setTime(event.currentTarget.currentTime)
                }
              >
                <track kind="captions" />
              </video>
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
              <div className="flex flex-col gap-2">
                <Textarea
                  aria-label="Note"
                  placeholder={`A note at ${clock(pinned ?? time)}…`}
                  value={draft}
                  rows={2}
                  onFocus={() => {
                    if (pinned === undefined) {
                      player.current?.pause();
                      setPinned(player.current?.currentTime ?? time);
                    }
                  }}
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
                {error === undefined ? null : (
                  <p className="text-destructive text-sm">{error}</p>
                )}
              </div>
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
                    current={Math.abs(note.at - time) < 0.5}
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

function Videos({ params }: StudioScreenProps) {
  const { library, error } = useLibrary();
  if (error !== undefined)
    return <p className="p-6 text-destructive text-sm">{error}</p>;
  if (library === undefined) return null;
  const video =
    params.video === undefined
      ? undefined
      : library.videos.find((item) => item.id === params.video);
  if (params.video !== undefined && video === undefined)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FilmIcon />
          </EmptyMedia>
          <EmptyTitle>That video is gone</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => ctx.open("videos")}>All videos</Button>
        </EmptyContent>
      </Empty>
    );
  return video === undefined ? (
    <LibraryView library={library} />
  ) : (
    <Review video={video} />
  );
}

/** The agent adding a version: a card that opens it for review. */
function VersionCard({ args, result, isError, running, open }: ToolCardProps) {
  const video = typeof args.video === "string" ? args.video : "";
  return (
    <div className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
      <FilmIcon className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate">
          {running
            ? "Adding a version…"
            : isError === true
              ? "Could not add the version"
              : (result ?? "Added a version")}
        </p>
        {typeof args.summary === "string" ? (
          <p className="truncate text-muted-foreground text-xs">
            {args.summary}
          </p>
        ) : null}
      </div>
      {running || isError === true || video === "" ? null : (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => open("videos", { video })}
        >
          Review
        </Button>
      )}
    </div>
  );
}
