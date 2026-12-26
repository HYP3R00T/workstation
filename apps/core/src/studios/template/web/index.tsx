// The screen: the list, and a field that adds to it.
import type { StudioWebContext } from "@workstation/studio-api";
import {
  Button,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
  Input,
} from "@workstation/ui";
import { ListTodoIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import type { Item } from "../core/items.ts";

export default function activate(ctx: StudioWebContext) {
  /** The list as it is now, whoever changes it or takes a change back. */
  const useItems = () => ctx.api.use<Item[]>("/items").data;

  function List() {
    const items = useItems();
    const [text, setText] = useState("");
    const [problem, setProblem] = useState<string>();
    const [chosen, setChosen] = useState<number>();
    /** A tick shows at the press; the list that comes back takes its place. */
    const [ticked, setTicked] = useState<{ id: number; done: boolean }>();
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new list is the trigger
    useEffect(() => setTicked(undefined), [items]);
    const item = items?.find(({ id }) => id === chosen);

    // When the person points at a part, the agent also hears which item is selected.
    useEffect(() => {
      ctx.select(item && { label: item.text, detail: `item ${item.id}` });
    }, [item]);

    /** Does one thing with the studio's routes, and shows why when it fails. */
    const run = async (work: () => Promise<unknown>) => {
      try {
        await work();
        setProblem(undefined);
        return true;
      } catch (error) {
        setProblem(error instanceof Error ? error.message : String(error));
        return false;
      }
    };

    const add = async (event: FormEvent) => {
      event.preventDefault();
      if (await run(() => ctx.actions.run("add_item", { text }))) setText("");
    };

    const tick = async (id: number, done: boolean) => {
      setTicked({ id, done });
      if (!(await run(() => ctx.api.post("/done", { id, done }))))
        setTicked(undefined);
    };

    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6 pb-24">
        <form className="flex gap-2" onSubmit={(event) => void add(event)}>
          <Input
            aria-label="New item"
            placeholder="New item"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" size="icon" aria-label="Add">
            <PlusIcon />
          </Button>
        </form>
        <ErrorLine>{problem}</ErrorLine>
        {items?.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListTodoIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing here yet</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-1">
            {items
              ?.map((item) =>
                item.id === ticked?.id ? { ...item, ...ticked } : item,
              )
              .map(({ id, text, done }) => (
                <li key={id}>
                  <div
                    className={`flex items-center gap-3 rounded-lg bg-card px-3 text-sm ${id === chosen ? "ring-2 ring-ring" : ""}`}
                  >
                    <input
                      type="checkbox"
                      aria-label={text}
                      checked={done}
                      onChange={() => void tick(id, !done)}
                    />
                    <button
                      type="button"
                      aria-pressed={id === chosen}
                      className={`flex-1 py-2 text-left ${done ? "text-muted-foreground line-through" : ""}`}
                      onClick={() => setChosen(id === chosen ? undefined : id)}
                    >
                      {text}
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </div>
    );
  }

  ctx.screens.add({ id: "list", title: "List", component: List });
}
