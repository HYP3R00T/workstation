import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
  Switch,
} from "@workstation/ui";
import { SlidersHorizontalIcon } from "lucide-react";
import { useWidgets } from "@/features/widgets/widgets.ts";
import { useShell } from "@/state/shell.ts";
import { defaultHidden, HOME_WIDGETS, setHome, useHome } from "./home.ts";
import { ScenePicker } from "./ScenePicker.tsx";

/** Customize, beside the cards: show or hide each one, and pick the scene. The greeting is in Appearance. */
export function Customize() {
  const home = useHome();
  const shell = useShell();
  const widgets = useWidgets();
  const cards = HOME_WIDGETS.flatMap((id) => widgets.get(id)?.info ?? []);
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        <SlidersHorizontalIcon />
        Customize
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        // It opens below the button and stays there, sliding along instead of jumping above it.
        collisionAvoidance={{ side: "none", align: "shift" }}
        aria-label="Customize Home"
        className="max-h-(--available-height) w-[22rem] gap-3 overflow-y-auto rounded-xl bg-popover/85 p-3 shadow-2xl shadow-black/40 ring-white/10 backdrop-blur-xl"
      >
        <div className="flex items-center">
          <h2 className="flex-1 text-xs font-medium text-muted-foreground">
            Cards
          </h2>
          <Button
            variant="ghost"
            size="xs"
            disabled={home.hidden.join() === defaultHidden().join()}
            onClick={() => setHome({ ...home, hidden: defaultHidden() })}
          >
            Reset
          </Button>
        </div>
        <div className="-mt-1 grid grid-cols-2 gap-x-4">
          {cards.map((card) => {
            const on = !home.hidden.includes(card.id);
            return (
              <div
                key={card.id}
                className="flex h-7 min-w-0 items-center gap-2 text-[13px]"
              >
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    !on && "text-muted-foreground",
                  )}
                >
                  {card.title}
                </span>
                <Switch
                  size="sm"
                  checked={on}
                  aria-label={`Show ${card.title}`}
                  onCheckedChange={(next) =>
                    setHome({
                      ...home,
                      hidden: next
                        ? home.hidden.filter((item) => item !== card.id)
                        : [...home.hidden, card.id],
                    })
                  }
                />
              </div>
            );
          })}
        </div>
        <Separator className="bg-foreground/10" />
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">Scene</h2>
          <ScenePicker
            compact
            min={0}
            onUpload={() => shell.openPreferences("appearance")}
          />
        </div>
        <button
          type="button"
          onClick={() => shell.openPreferences("appearance")}
          className="self-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
        >
          Greeting and your own picture in Appearance
        </button>
      </PopoverContent>
    </Popover>
  );
}
