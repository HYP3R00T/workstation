// The file viewer: a file of the conversation's project shown in the right-hand panel's Outputs tab. HTML renders in a
// frame with scripts off (a button allows them), images zoom, Markdown and code read as in the chat, a CSV file is a table,
// and the browser shows PDF files and plays sound and video. The file comes
// from Core, which refuses any path outside the project's folders.

import type { SkillFileContent } from "@workstation/protocol";
import { cn, ErrorLine, Hint, IconButton } from "@workstation/ui";
import {
  ArrowLeftIcon,
  MaximizeIcon,
  ShieldAlertIcon,
  ShieldIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Markdown, MarkdownCode } from "@/components/Markdown.tsx";
import { request } from "@/lib/api.ts";
import { type FileKind, kindOf, languageOf, nameOf } from "@/lib/file-kinds.ts";
import { useOpenFile } from "@/state/viewed-file.ts";
import { CsvTable } from "./CsvTable.tsx";
import { FileTypeIcon } from "./FileTypeIcon.tsx";

const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

const ZOOMS = [0.5, 1, 2, 4] as const;

export function FileViewer({
  conversationId,
  path,
  onBack,
}: {
  conversationId: number;
  path: string;
  onBack: () => void;
}) {
  const kind = kindOf(path);
  const [content, setContent] = useState<SkillFileContent>();
  const [failed, setFailed] = useState<string>();
  const [scripts, setScripts] = useState(false);
  // 0 fits the panel; the rest are the steps of ZOOMS.
  const [zoom, setZoom] = useState(-1);
  const query = `conversation=${conversationId}&path=${encodeURIComponent(path)}`;

  useEffect(() => {
    setContent(undefined);
    setFailed(undefined);
    setScripts(false);
    setZoom(-1);
    let current = true;
    void request<SkillFileContent>("GET", `/api/files?${query}`).then(
      (answer) => {
        if (!current) return;
        if (answer.ok) setContent(answer.value);
        else setFailed(answer.problem);
      },
    );
    return () => {
      current = false;
    };
  }, [query]);

  return (
    <div className="flex min-h-0 flex-col gap-2 pt-1">
      <div className="flex h-8 items-center gap-1">
        <IconButton label="Back to the files" onClick={onBack}>
          <ArrowLeftIcon />
        </IconButton>
        <Hint
          label={path}
          render={
            <span className="min-w-0 flex-1 truncate font-mono text-xs" />
          }
        >
          {nameOf(path)}
        </Hint>
        {content === undefined ? null : (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {size(content.bytes)}
          </span>
        )}
        {kind === "html" && content?.kind === "text" ? (
          <IconButton
            label={
              scripts
                ? "Scripts are on: turn them off"
                : "Allow this page to run scripts"
            }
            aria-pressed={scripts}
            onClick={() => setScripts((on) => !on)}
          >
            {scripts ? <ShieldAlertIcon /> : <ShieldIcon />}
          </IconButton>
        ) : null}
        {kind === "image" && content?.kind === "image" ? (
          <>
            <IconButton
              label="Zoom out"
              disabled={zoom <= 0}
              onClick={() => setZoom((step) => Math.max(0, step - 1))}
            >
              <ZoomOutIcon />
            </IconButton>
            <IconButton
              label="Zoom in"
              disabled={zoom >= ZOOMS.length - 1}
              onClick={() =>
                setZoom((step) => Math.min(ZOOMS.length - 1, step + 1))
              }
            >
              <ZoomInIcon />
            </IconButton>
            <IconButton label="Fit to the panel" onClick={() => setZoom(-1)}>
              <MaximizeIcon />
            </IconButton>
          </>
        ) : null}
      </div>
      {failed !== undefined ? (
        <ErrorLine>{failed}</ErrorLine>
      ) : content === undefined ? null : (
        <Body
          path={path}
          kind={kind}
          content={content}
          query={query}
          scripts={scripts}
          zoom={zoom}
        />
      )}
    </div>
  );
}

function Body({
  path,
  kind,
  content,
  query,
  scripts,
  zoom,
}: {
  path: string;
  kind: FileKind | undefined;
  content: SkillFileContent;
  query: string;
  scripts: boolean;
  zoom: number;
}) {
  const media = `/api/files/media?${query}`;
  if (kind === "pdf")
    return (
      <iframe
        title={nameOf(path)}
        src={media}
        className="h-[75vh] w-full rounded-md bg-white"
      />
    );
  if (kind === "audio")
    // biome-ignore lint/a11y/useMediaCaption: the file has no captions of its own
    return <audio controls src={media} className="w-full" />;
  if (kind === "video")
    return (
      // biome-ignore lint/a11y/useMediaCaption: the file has no captions of its own
      <video controls src={media} className="max-h-[70vh] w-full rounded-md" />
    );
  if (content.kind === "image" && content.dataUrl !== undefined)
    return (
      <div className="max-h-[70vh] overflow-auto rounded-md bg-muted/40 p-2">
        <img
          src={content.dataUrl}
          alt={nameOf(path)}
          draggable={false}
          className={cn(
            "mx-auto block",
            zoom < 0 && "max-h-[60vh] max-w-full object-contain",
          )}
          style={
            zoom < 0
              ? undefined
              : { width: `${(ZOOMS[zoom] ?? 1) * 100}%`, maxWidth: "none" }
          }
        />
      </div>
    );
  if (content.kind === "large")
    return (
      <p className="text-xs text-muted-foreground">
        This file is too large to show here ({size(content.bytes)}).
      </p>
    );
  if (content.kind === "binary" || content.text === undefined)
    return (
      <p className="text-xs text-muted-foreground">
        This file is not text, so it cannot be shown here.
      </p>
    );
  if (kind === "html")
    return (
      <iframe
        key={`${query}-${scripts}`}
        title={nameOf(path)}
        src={`/api/files/raw?${query}&scripts=${scripts ? 1 : 0}`}
        sandbox={scripts ? "allow-scripts" : ""}
        referrerPolicy="no-referrer"
        className="h-[70vh] w-full rounded-md bg-white"
      />
    );
  if (kind === "table")
    return (
      <CsvTable
        text={content.text}
        separator={/\.tsv$/i.test(path) ? "\t" : ","}
      />
    );
  if (kind === "markdown") return <Markdown text={content.text} />;
  return <MarkdownCode code={content.text} lang={languageOf(path)} />;
}

/** A card for one file in the conversation: its icon and name, and a click opens it in the panel. */
export function FileCard({ path }: { path: string }) {
  const open = useOpenFile();
  if (open === undefined || kindOf(path) === undefined) return null;
  return (
    <Hint
      label={path}
      whenCut
      render={
        <button
          type="button"
          onClick={() => open(path)}
          aria-label={`Open ${nameOf(path)}`}
          className="flex w-full max-w-sm items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-left text-sm hover:bg-muted"
        />
      }
    >
      <FileTypeIcon
        path={path}
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1 truncate">{nameOf(path)}</span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ""}
      </span>
    </Hint>
  );
}
