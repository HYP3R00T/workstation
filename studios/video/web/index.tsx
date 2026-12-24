// The video studio's screens: the library, and the chat card for a version the agent added. One video's review is in
// Review.tsx.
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
  IconButton,
  Input,
} from "@workstation/ui";
import { CheckIcon, FilmIcon, PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { Library, Video } from "../core/state.ts";
import { ctx, errorText, setContext } from "./ctx.ts";
import { Review } from "./Review.tsx";

export default function activate(context: StudioWebContext) {
  setContext(context);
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
