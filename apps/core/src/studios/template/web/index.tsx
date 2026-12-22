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
  function List() {
    const [items, setItems] = useState<Item[]>();
    const [text, setText] = useState("");
    const [problem, setProblem] = useState<string>();

    /** Does one thing with the studio's routes, and shows why when it fails. */
    const run = async (work: () => Promise<Item[]>) => {
      try {
        setItems(await work());
        setProblem(undefined);
        return true;
      } catch (error) {
        setProblem(error instanceof Error ? error.message : String(error));
        return false;
      }
    };

    useEffect(() => {
      void run(() => ctx.api.get<Item[]>("/items"));
      return ctx.events.on((type, data) => {
        if (type === "items") setItems(data as Item[]);
      });
    }, []);

    const add = async (event: FormEvent) => {
      event.preventDefault();
      if (await run(() => ctx.api.post<Item[]>("/items", { text })))
        setText("");
    };

    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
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
            {items?.map(({ id, text, done }) => (
              <li key={id}>
                <label className="flex items-center gap-3 rounded-lg bg-card px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() =>
                      void run(() =>
                        ctx.api.post<Item[]>("/done", { id, done: !done }),
                      )
                    }
                  />
                  <span
                    className={done ? "text-muted-foreground line-through" : ""}
                  >
                    {text}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  ctx.screens.add({ id: "list", title: "List", component: List });
}
