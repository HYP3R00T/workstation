// The test studio's screen: the count, and a button that adds one.
import type {
  StudioScreenProps,
  StudioWebContext,
} from "@workstation/studio-api";
import { Button } from "@workstation/ui";
import { PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";

export default function activate(ctx: StudioWebContext) {
  function Counter(_props: StudioScreenProps) {
    const [count, setCount] = useState<number>();
    useEffect(() => {
      void ctx.api
        .get<{ count: number }>("/count")
        .then((value) => setCount(value.count));
      return ctx.events.on((type, data) => {
        if (type === "counted") setCount((data as { count: number }).count);
      });
    }, []);
    return (
      <div className="flex items-center gap-3 p-6">
        <span className="text-2xl tabular-nums">{count ?? "…"}</span>
        <Button
          aria-label="Add one"
          size="icon"
          onClick={() => void ctx.api.post("/count")}
        >
          <PlusIcon />
        </Button>
      </div>
    );
  }
  ctx.screens.add({ id: "counter", title: "Counter", component: Counter });
}
