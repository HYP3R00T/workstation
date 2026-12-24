// The screen: the pad. The widget: a field that puts a note on it from Home, and the newest notes.
import {
  Canvas,
  type CanvasItem,
  withCanvasChange,
} from "@workstation/parts/canvas";
import type { StudioWebContext } from "@workstation/studio-api";
import { ErrorLine, Input } from "@workstation/ui";
import { useEffect, useState } from "react";

const nameOf = (item: CanvasItem) =>
  (item.kind === "stroke" ? "" : item.text) || item.kind;

export default function activate(ctx: StudioWebContext) {
  /** What is on the pad. A change shows at once, before it is kept, and goes back when it is refused. */
  const usePad = () => {
    const { data, error } = ctx.api.use<CanvasItem[]>("/items");
    const [ahead, setAhead] = useState<CanvasItem[]>();
    const [problem, setProblem] = useState<string>();
    // biome-ignore lint/correctness/useExhaustiveDependencies: with each new reading
    useEffect(() => setAhead(undefined), [data]);
    const run = async (action: string, args: Record<string, unknown>) => {
      setProblem(undefined);
      try {
        await ctx.actions.run(action, args);
        return true;
      } catch (reason) {
        setAhead(undefined);
        setProblem(reason instanceof Error ? reason.message : String(reason));
        return false;
      }
    };
    return { items: ahead ?? data, setAhead, problem: problem ?? error, run };
  };

  function Pad() {
    const { items, setAhead, problem, run } = usePad();
    if (items === undefined)
      return <ErrorLine className="p-6">{problem}</ErrorLine>;
    return (
      <div className="flex h-full flex-col">
        <ErrorLine className="px-4 py-2">{problem}</ErrorLine>
        <Canvas
          label="Scratch pad"
          className="min-h-0 flex-1"
          items={items}
          onChange={(change) => {
            setAhead(withCanvasChange(items, change));
            void run("change", change);
          }}
          onSelect={(ids) => {
            const chosen = items.filter(({ id }) => ids.includes(id));
            const [first] = chosen;
            if (first === undefined) return ctx.select();
            ctx.select({
              label:
                chosen.length === 1
                  ? nameOf(first).slice(0, 60)
                  : `${chosen.length} things`,
              detail: `on the scratch pad: ${chosen.map((item) => `${item.kind} ${item.id}`).join(", ")}`,
            });
          }}
        />
      </div>
    );
  }

  function Jot() {
    const { items, problem, run } = usePad();
    const [text, setText] = useState("");
    const notes = (items ?? [])
      .flatMap((item) => (item.kind === "note" && item.text ? [item] : []))
      .slice(-6)
      .reverse();
    return (
      <div className="flex flex-col gap-2">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() === "") return;
            void run("add_notes", { texts: [text] }).then(
              (added) => added && setText(""),
            );
          }}
        >
          <Input
            aria-label="New note"
            placeholder="New note"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </form>
        <ErrorLine>{problem}</ErrorLine>
        <ul className="flex flex-col gap-1 text-sm">
          {notes.map(({ id, text }) => (
            <li key={id} className="truncate">
              {text}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  ctx.screens.add({ id: "pad", title: "Pad", component: Pad });
  ctx.widgets.add("jot", Jot);
}
