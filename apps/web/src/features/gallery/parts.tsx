// An example for each of the larger parts studios are made of (@workstation/parts), with fixture data and enough state
// to be tried. Each loads when it is chosen, as it does in a studio.
import type { BoardCard } from "@workstation/parts/board";
import type { CalendarEvent } from "@workstation/parts/calendar";
import type { CanvasChange, CanvasItem } from "@workstation/parts/canvas";
import type { PlayerHandle } from "@workstation/parts/player";
import type { TimelineClip } from "@workstation/parts/timeline";
import { Spinner } from "@workstation/ui";
import {
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useMemo,
  useRef,
  useState,
} from "react";

const Board = lazy(async () => ({
  default: (await import("@workstation/parts/board")).Board,
}));
const Calendar = lazy(async () => ({
  default: (await import("@workstation/parts/calendar")).Calendar,
}));
const Canvas = lazy(async () => {
  const { Canvas: View, withCanvasChange } = await import(
    "@workstation/parts/canvas"
  );
  return {
    default: ({ start }: { start: CanvasItem[] }) => {
      const [items, setItems] = useState(start);
      return (
        <View
          label="Canvas"
          items={items}
          onChange={(change: CanvasChange) =>
            setItems(withCanvasChange(items, change))
          }
          className="h-full"
        />
      );
    },
  };
});
const Chart = lazy(async () => ({
  default: (await import("@workstation/parts/chart")).Chart,
}));
const Sparkline = lazy(async () => ({
  default: (await import("@workstation/parts/chart")).Sparkline,
}));
const Editor = lazy(async () => ({
  default: (await import("@workstation/parts/editor")).Editor,
}));
const ModelView = lazy(async () => ({
  default: (await import("@workstation/parts/model")).ModelView,
}));
const Player = lazy(async () => ({
  default: (await import("@workstation/parts/player")).Player,
}));
const DataTable = lazy(async () => ({
  default: (await import("@workstation/parts/table")).DataTable,
})) as unknown as typeof import("@workstation/parts/table").DataTable &
  ComponentType;
const Timeline = lazy(async () => ({
  default: (await import("@workstation/parts/timeline")).Timeline,
}));

const Place = ({ children }: { children: ReactNode }) => (
  <Suspense
    fallback={
      <div className="flex h-60 items-center justify-center">
        <Spinner />
      </div>
    }
  >
    <div className="h-140 p-4">{children}</div>
  </Suspense>
);

/** `days` from today, as "2026-12-23". */
function day(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString("sv-SE");
}

export function BoardExample() {
  const [cards, setCards] = useState<readonly BoardCard[]>([
    { id: 1, column: "todo", title: "Write the outline" },
    { id: 2, column: "todo", title: "Find three pictures" },
    { id: 3, column: "doing", title: "Record the intro" },
    { id: 4, column: "done", title: "Pick a title" },
  ]);
  return (
    <Place>
      <Board
        columns={[
          { id: "todo", title: "To do" },
          { id: "doing", title: "Doing" },
          { id: "done", title: "Done" },
        ]}
        cards={cards}
        onMove={(card, { column, index }) => {
          const rest = cards.filter(({ id }) => id !== card.id);
          const next = rest.filter((item) => item.column === column)[index];
          const at = next === undefined ? rest.length : rest.indexOf(next);
          setCards(rest.toSpliced(at, 0, { ...card, column }));
        }}
      />
    </Place>
  );
}

export function CalendarExample() {
  const [events, setEvents] = useState<readonly CalendarEvent[]>([
    { id: 1, title: "Stand-up", start: `${day(0)}T09:30`, color: 1 },
    { id: 2, title: "Lunch", start: `${day(0)}T12:00`, color: 6 },
    {
      id: 3,
      title: "Interview",
      start: `${day(0)}T12:30`,
      end: `${day(0)}T14:00`,
      color: 2,
    },
    { id: 4, title: "Trip", start: day(2), end: day(5), color: 3 },
    { id: 5, title: "Release", start: day(-3), color: 5 },
  ]);
  return (
    <Place>
      <Calendar
        events={events}
        onMove={(event, to) =>
          setEvents(
            events.map((item) =>
              item.id === event.id ? { ...item, ...to } : item,
            ),
          )
        }
        onCreate={(at) =>
          setEvents([...events, { id: Date.now(), title: "New", ...at }])
        }
      />
    </Place>
  );
}

const THINGS: CanvasItem[] = [
  {
    id: "a",
    kind: "note",
    x: 40,
    y: 40,
    w: 180,
    h: 110,
    text: "Double-click to write",
  },
  {
    id: "b",
    kind: "box",
    x: 330,
    y: 50,
    w: 170,
    h: 90,
    text: "Idea",
    color: 1,
  },
  { id: "c", kind: "arrow", x: 225, y: 95, w: 95, h: 0 },
  {
    id: "d",
    kind: "ellipse",
    x: 340,
    y: 210,
    w: 150,
    h: 90,
    text: "Done",
    color: 6,
  },
  {
    id: "e",
    kind: "stroke",
    color: 2,
    points: [60, 230, 90, 210, 120, 240, 150, 210, 180, 240, 210, 215],
  },
];

export function CanvasExample() {
  return (
    <Place>
      <Canvas start={THINGS} />
    </Place>
  );
}

const DAYS = Array.from({ length: 14 }, (_, at) => day(at - 13).slice(5));
const wave = (from: number, by: number) =>
  DAYS.map((_, at) => Math.round(from + by * Math.sin(at / 2) + at * 2));
const SERIES = [
  { name: "Drafts", values: wave(40, 12) },
  { name: "Edits", values: wave(22, 9) },
  { name: "Posts", values: wave(12, 6) },
];

export function ChartExample() {
  return (
    <Suspense>
      <div className="grid gap-8 p-6 lg:grid-cols-2">
        <Chart label="By day" labels={DAYS} series={SERIES} kind="stacked" />
        <Chart label="By day" labels={DAYS} series={SERIES} kind="line" />
        <Chart
          label="Drafts by day"
          labels={DAYS}
          series={SERIES.slice(0, 1)}
          kind="area"
        />
        <div className="flex flex-col gap-4">
          <Chart
            label="By kind"
            labels={["Videos", "Posts", "Letters"]}
            series={[{ name: "Count", values: [12, 31, 7] }]}
          />
          <Sparkline label="Drafts" values={wave(40, 12)} />
        </div>
      </div>
    </Suspense>
  );
}

const TEXT = `# Notes for the talk

Three things to **show**, in this order:

- [x] The board
- [ ] The calendar
- [ ] A *drawing*

> Keep it under ten minutes.

See [the outline](https://example.com) and \`demo.ts\`.
`;

export function EditorExample() {
  const [text, setText] = useState(TEXT);
  return (
    <Place>
      <Editor label="Notes" value={text} onChange={setText} />
    </Place>
  );
}

/** A small house as an OBJ file. */
const HOUSE = `v -1 0 -1
v 1 0 -1
v 1 0 1
v -1 0 1
v -1 1 -1
v 1 1 -1
v 1 1 1
v -1 1 1
v 0 1.8 -1
v 0 1.8 1
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8
f 5 6 9
f 7 8 10
f 6 7 10 9
f 8 5 9 10
f 1 4 3 2
`;

export function ModelExample() {
  const file = useMemo(() => new Blob([HOUSE]), []);
  return (
    <Place>
      <ModelView label="A house" file={file} kind="obj" className="h-full" />
    </Place>
  );
}

/** Twelve seconds of a quiet tone that rises, as a WAV file. */
function tone(): string {
  const rate = 8000;
  const count = rate * 12;
  const bytes = new DataView(new ArrayBuffer(44 + count * 2));
  const word = (at: number, text: string) => {
    for (const [n, letter] of [...text].entries())
      bytes.setUint8(at + n, letter.charCodeAt(0));
  };
  word(0, "RIFF");
  bytes.setUint32(4, 36 + count * 2, true);
  word(8, "WAVEfmt ");
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 1, true);
  bytes.setUint32(24, rate, true);
  bytes.setUint32(28, rate * 2, true);
  bytes.setUint16(32, 2, true);
  bytes.setUint16(34, 16, true);
  word(36, "data");
  bytes.setUint32(40, count * 2, true);
  for (let at = 0; at < count; at += 1) {
    const time = at / rate;
    bytes.setInt16(
      44 + at * 2,
      Math.sin(2 * Math.PI * (220 + time * 10) * time) * 3000,
      true,
    );
  }
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

export function PlayerExample() {
  const src = useMemo(tone, []);
  const player = useRef<PlayerHandle>(null);
  return (
    <Suspense>
      <div className="p-6">
        <Player
          ref={player}
          src={src}
          kind="audio"
          markers={[
            { id: 1, at: 3, label: "Starts too low" },
            { id: 2, at: 8.5, label: "Good", color: 6 },
          ]}
        />
      </div>
    </Suspense>
  );
}

type Line = {
  id: number;
  title: string;
  pages: number;
  due: string | null;
  state: string;
  read: boolean;
};

export function TableExample() {
  const [rows, setRows] = useState<readonly Line[]>(() =>
    Array.from({ length: 2000 }, (_, at) => ({
      id: at + 1,
      title: `Chapter ${at + 1}`,
      pages: ((at * 37) % 60) + 4,
      due: at % 5 === 0 ? null : day(at % 40),
      state: ["Draft", "Edit", "Done"][at % 3] ?? "Draft",
      read: at % 4 === 0,
    })),
  );
  return (
    <Place>
      <DataTable
        label="Chapters"
        columns={[
          { id: "title", title: "Title", edit: true },
          { id: "pages", title: "Pages", kind: "number", edit: true },
          { id: "due", title: "Due", kind: "date", edit: true },
          {
            id: "state",
            title: "State",
            kind: "choice",
            options: ["Draft", "Edit", "Done"],
            edit: true,
          },
          { id: "read", title: "Read", kind: "check", edit: true },
        ]}
        rows={rows}
        onEdit={(row, column, value) =>
          setRows(
            rows.map((item) =>
              item.id === row.id ? { ...item, [column]: value } : item,
            ),
          )
        }
      />
    </Place>
  );
}

export function TimelineExample() {
  const [clips, setClips] = useState<readonly TimelineClip[]>([
    { id: 1, track: "video", start: 0, end: 8, title: "Intro", color: 1 },
    { id: 2, track: "video", start: 8, end: 21, title: "Interview", color: 1 },
    { id: 3, track: "sound", start: 1.5, end: 18, title: "Music", color: 6 },
    { id: 4, track: "text", start: 3, end: 7, title: "Name", color: 2 },
  ]);
  const [time, setTime] = useState(5);
  const [selected, setSelected] = useState<string | number>();
  return (
    <Suspense>
      <div className="p-4">
        <Timeline
          duration={30}
          tracks={[
            { id: "text", title: "Text" },
            { id: "video", title: "Video" },
            { id: "sound", title: "Sound" },
          ]}
          clips={clips}
          time={time}
          onSeek={setTime}
          markers={[{ at: 12, label: "Cut here" }]}
          selected={selected}
          onSelect={(clip) => setSelected(clip?.id)}
          onChange={(clip, to) =>
            setClips(
              clips.map((item) =>
                item.id === clip.id ? { ...item, ...to } : item,
              ),
            )
          }
          onRemove={(clip) =>
            setClips(clips.filter(({ id }) => id !== clip.id))
          }
        />
      </div>
    </Suspense>
  );
}
