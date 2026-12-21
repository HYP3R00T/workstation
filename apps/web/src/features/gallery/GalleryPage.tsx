// The gallery's main area, shaped like the shadcn blocks page: the component's name and a one-line purpose, a Preview
// and Code switch, width presets, a reload, and under them a stage holding the component in a container that can be
// dragged to any width. Preview shows the example from examples.tsx; Code shows the component's own source file.

import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  ErrorBoundary,
  Hint,
  IconButton,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import {
  CodeXmlIcon,
  EyeIcon,
  MonitorIcon,
  RotateCwIcon,
  SmartphoneIcon,
  TabletIcon,
} from "lucide-react";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { useHighlightedCode } from "@/hooks/use-highlighted-code.ts";
import { GALLERY, type GalleryEntry } from "./registry.tsx";
import { useSelectedComponent } from "./selection.ts";
import { loadSource } from "./sources.ts";

const PRESETS = { desktop: undefined, tablet: 768, mobile: 375 } as const;
type Preset = keyof typeof PRESETS | "custom";
const MIN_WIDTH = 240;

export function GalleryPage() {
  const id = useSelectedComponent();
  const entry = GALLERY.find((item) => item.id === id) ?? GALLERY[0];
  if (entry === undefined) return null;
  return <Viewer key={entry.id} entry={entry} />;
}

function Viewer({ entry }: { entry: GalleryEntry }) {
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [width, setWidth] = useState<number | undefined>(entry.width);
  const [shown, setShown] = useState<number>();
  const [reloads, setReloads] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  // The width on screen, which is what the readout says whether it was dragged, chosen or left to fill.
  useEffect(() => {
    const node = frame.current;
    if (node === null) return;
    const watch = new ResizeObserver(() =>
      setShown(Math.round(node.getBoundingClientRect().width)),
    );
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  const preset: Preset =
    width === undefined
      ? "desktop"
      : width === PRESETS.tablet
        ? "tablet"
        : width === PRESETS.mobile
          ? "mobile"
          : "custom";
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const node = frame.current;
    const room = stage.current;
    if (node === null || room === null) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const from = event.clientX;
    const start = node.getBoundingClientRect().width;
    const most = room.clientWidth - 48;
    const move = (next: globalThis.PointerEvent) =>
      setWidth(
        Math.round(
          Math.min(most, Math.max(MIN_WIDTH, start + next.clientX - from)),
        ),
      );
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };

  const Example = entry.example;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-border/50 px-4">
        <ToggleGroup
          variant="segmented"
          aria-label="Preview or code"
          value={[tab]}
          onValueChange={(next) => {
            if (next[0] !== undefined) setTab(next[0]);
          }}
        >
          {[
            { value: "preview", label: "Preview", icon: <EyeIcon /> },
            { value: "code", label: "Code", icon: <CodeXmlIcon /> },
          ].map((option) => (
            <Hint
              key={option.value}
              label={option.label}
              render={
                <ToggleGroupItem
                  value={option.value}
                  aria-label={option.label}
                />
              }
            >
              {option.icon}
            </Hint>
          ))}
        </ToggleGroup>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm leading-tight font-semibold">
            {entry.title}
          </h1>
        </div>
        {tab === "preview" ? (
          <>
            <span
              title="Width of the container, in pixels"
              className="w-14 text-right text-xs text-muted-foreground tabular-nums"
            >
              {shown === undefined ? "" : `${shown} px`}
            </span>
            <ToggleGroup
              variant="segmented"
              aria-label="Width"
              value={[preset]}
              onValueChange={(values) => {
                const next = values[0];
                if (next === undefined) return;
                if (next !== "custom") setWidth(PRESETS[next]);
              }}
            >
              {[
                {
                  value: "desktop",
                  label: "Fill the area",
                  icon: <MonitorIcon />,
                },
                {
                  value: "tablet",
                  label: "Tablet, 768 px",
                  icon: <TabletIcon />,
                },
                {
                  value: "mobile",
                  label: "Phone, 375 px",
                  icon: <SmartphoneIcon />,
                },
              ].map((option) => (
                <Hint
                  key={option.value}
                  label={option.label}
                  render={
                    <ToggleGroupItem
                      value={option.value}
                      aria-label={option.label}
                    />
                  }
                >
                  {option.icon}
                </Hint>
              ))}
            </ToggleGroup>
            <IconButton
              label="Reload the preview"
              side="bottom"
              onClick={() => setReloads(reloads + 1)}
            >
              <RotateCwIcon />
            </IconButton>
          </>
        ) : null}
      </header>
      {tab === "preview" ? (
        <div
          ref={stage}
          className="min-h-0 flex-1 overflow-auto bg-muted/60 p-4 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px]"
        >
          <div
            className="relative"
            style={{ width: width ?? "100%", maxWidth: "100%" }}
            ref={frame}
          >
            <div className="min-h-60 overflow-auto rounded-xl bg-background shadow-sm">
              <ErrorBoundary where={`gallery ${entry.id}`} key={reloads}>
                <Example />
              </ErrorBoundary>
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: a drag handle has no native element */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-valuenow={shown ?? MIN_WIDTH}
              aria-valuemin={MIN_WIDTH}
              aria-label="Drag to resize the preview; double-click to fill the area"
              tabIndex={0}
              onPointerDown={drag}
              onDoubleClick={() => setWidth(undefined)}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 40 : 10;
                const now = shown ?? MIN_WIDTH;
                if (event.key === "ArrowRight") setWidth(now + step);
                if (event.key === "ArrowLeft")
                  setWidth(Math.max(MIN_WIDTH, now - step));
              }}
              className="absolute top-1/2 -right-3.5 flex h-12 w-3 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="h-6 w-1 rounded-full bg-border" />
            </div>
          </div>
        </div>
      ) : (
        <Source entry={entry} />
      )}
    </div>
  );
}

function Source({ entry }: { entry: GalleryEntry }) {
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    void loadSource(entry.source, entry.from).then(
      (next) => live && setText(next),
    );
    return () => {
      live = false;
    };
  }, [entry.source, entry.from]);
  const lines = useHighlightedCode(text, "tsx");
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <p className="pb-2 font-mono text-xs text-muted-foreground">
        {entry.source} · import from{" "}
        <span className="text-foreground">{entry.from}</span>
      </p>
      <CodeBlock size="sm">
        <CodeBlockCopyButton
          value={text}
          className="absolute top-2 right-2 z-10"
        />
        <CodeBlockContent lineNumbers={false} className="text-xs">
          {lines.map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a line is its position in the file
            <span key={index} className="block min-h-lh">
              {line}
            </span>
          ))}
        </CodeBlockContent>
      </CodeBlock>
    </div>
  );
}
