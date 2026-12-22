// An icon by its Lucide name, as a widget's description gives it. The whole set is a file of its own, fetched when the
// first one shows.
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

let icons: Record<string, LucideIcon> | undefined;
let reading: Promise<void> | undefined;

const componentName = (name: string): string =>
  name
    .split("-")
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join("");

export function WidgetIcon({ name = "square" }: { name?: string | undefined }) {
  const [, setRead] = useState(icons !== undefined);
  useEffect(() => {
    if (icons !== undefined) return;
    reading ??= import("lucide-react").then((module) => {
      icons = module.icons as Record<string, LucideIcon>;
    });
    void reading.then(() => setRead(true));
  }, []);
  const Icon = icons?.[componentName(name)] ?? icons?.Square;
  return Icon === undefined ? (
    <span aria-hidden className="size-3.5 shrink-0" />
  ) : (
    <Icon aria-hidden className="size-3.5 shrink-0" />
  );
}
