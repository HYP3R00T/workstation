// One card, open beside the board or the calendar. What is typed is saved by itself a moment later.
import { Editor } from "@workstation/parts/editor";
import {
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workstation/ui";
import { Trash2Icon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Card, type Changes, type Column, spanOf } from "../core/cards.ts";

/** Words being typed: saved when the typing rests, the field is left or the card is closed. */
function useTyped(value: string, save: (value: string) => Promise<boolean>) {
  const [draft, setDraft] = useState<string>();
  const waiting = useRef<{ text: string; timer: number }>(undefined);
  const keep = useRef(save);
  keep.current = save;
  const flush = useCallback(() => {
    if (waiting.current === undefined) return;
    const { text, timer } = waiting.current;
    window.clearTimeout(timer);
    waiting.current = undefined;
    void keep.current(text).then((kept) => {
      if (kept) setDraft((now) => (now === text ? undefined : now));
    });
  }, []);
  useEffect(() => flush, [flush]);
  const type = (text: string) => {
    window.clearTimeout(waiting.current?.timer);
    setDraft(text);
    waiting.current = { text, timer: window.setTimeout(flush, 700) };
  };
  return { value: draft ?? value, type, flush };
}

export function Details({
  card,
  columns,
  onChange,
  onRemove,
  onClose,
}: {
  card: Card;
  columns: readonly Column[];
  onChange(changes: Changes): Promise<boolean>;
  onRemove(): void;
  onClose(): void;
}) {
  const title = useTyped(card.title, (text) => onChange({ title: text }));
  const notes = useTyped(card.notes, (text) => onChange({ notes: text }));
  const [day = "", time = ""] = (card.start ?? "").split("T");
  const [endDay = "", endTime = ""] = (card.end ?? "").split("T");
  const setSpan = (...parts: Parameters<typeof spanOf>) =>
    void onChange(spanOf(...parts));
  return (
    <aside
      aria-label={card.title}
      className="absolute inset-y-0 right-0 z-10 flex w-96 max-w-full flex-col gap-3 bg-background p-4 shadow-xl @4xl:static @4xl:shadow-none"
    >
      <div className="flex items-center gap-1">
        <Input
          aria-label="Title"
          className="flex-1 font-medium"
          value={title.value}
          onChange={(event) => title.type(event.target.value)}
          onBlur={title.flush}
        />
        <IconButton label="Remove the card" danger onClick={onRemove}>
          <Trash2Icon />
        </IconButton>
        <IconButton label="Close" onClick={onClose}>
          <XIcon />
        </IconButton>
      </div>
      <Select
        items={columns.map(({ id, title }) => ({
          value: String(id),
          label: title,
        }))}
        value={String(card.column)}
        onValueChange={(column) => {
          if (column !== null) void onChange({ column: Number(column) });
        }}
      >
        <SelectTrigger aria-label="Column" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {columns.map(({ id, title }) => (
            <SelectItem key={id} value={String(id)}>
              {title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="grid grid-cols-[auto_1fr_8.25rem] items-center gap-2 text-muted-foreground text-sm">
        <span>From</span>
        <Input
          type="date"
          aria-label="Day"
          value={day}
          onChange={({ target }) =>
            setSpan(target.value, time, endDay, endTime)
          }
        />
        <Input
          type="time"
          aria-label="Time"
          disabled={day === ""}
          value={time}
          onChange={({ target }) => setSpan(day, target.value, endDay, endTime)}
        />
        {day === "" ? null : (
          <>
            <span>To</span>
            <Input
              type="date"
              aria-label="Last day"
              min={day}
              value={endDay || day}
              onChange={({ target }) =>
                setSpan(day, time, target.value, endTime || time)
              }
            />
            <Input
              type="time"
              aria-label="End time"
              disabled={time === ""}
              value={endTime}
              onChange={({ target }) =>
                setSpan(day, time, endDay, target.value)
              }
            />
          </>
        )}
      </div>
      <Editor
        label="Notes"
        placeholder="Notes"
        value={notes.value}
        onChange={notes.type}
        onSave={notes.flush}
        className="min-h-0 flex-1"
      />
    </aside>
  );
}
