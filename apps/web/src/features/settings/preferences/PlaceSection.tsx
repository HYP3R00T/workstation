// One place's section on Skills and Agents, and in it what plugins brought, folded by plugin.
import { ListRow, Section } from "@workstation/ui";
import { PuzzleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PlacePath } from "@/features/settings/connections/PlacePath.tsx";
import { byPlugin, type Placed } from "./by-place.ts";

export function PlaceSection({
  id,
  place,
  looking,
  count,
  countLabel,
  none = "None yet.",
  children,
}: {
  /** Names the list in what this browser remembers of folded sections. */
  id: string;
  place: Pick<Placed<unknown>, "id" | "title" | "info" | "path"> & {
    items: readonly unknown[];
  };
  /** Something is looked for: nothing found is left folded away. */
  looking: boolean;
  count?: string | number;
  countLabel?: string;
  none?: string;
  children: ReactNode;
}) {
  return (
    <Section
      {...(looking ? {} : { foldId: `${id}:${place.id}` })}
      title={place.title}
      {...(place.info === undefined ? {} : { info: place.info })}
      {...(place.path === undefined
        ? {}
        : { badge: <PlacePath path={place.path} /> })}
      {...(count === undefined ? {} : { count })}
      {...(countLabel === undefined ? {} : { countLabel })}
    >
      {place.items.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">{none}</p>
      ) : (
        <div className="flex flex-col">{children}</div>
      )}
    </Section>
  );
}

export function PluginFolds<T extends { plugin?: string | undefined }>({
  items,
  one,
  isOff,
  looking,
  children,
}: {
  items: readonly T[];
  /** What there are of it: "skill". */
  one: string;
  isOff: (item: T) => boolean;
  looking: boolean;
  children: (items: readonly T[]) => ReactNode;
}) {
  return byPlugin(items).map(({ id, label, items: own }) => (
    <ListRow
      key={`${id}${looking ? ":looking" : ""}`}
      icon={<PuzzleIcon />}
      title={label}
      label={`${label}: its ${one}s`}
      defaultOpen={looking}
      muted={own.every(isOff)}
      trailing={
        <span className="shrink-0 text-xs text-muted-foreground">
          {own.every(isOff)
            ? "Off"
            : `${own.length} ${one}${own.length === 1 ? "" : "s"}`}
        </span>
      }
    >
      <div className="flex flex-col">{children(own)}</div>
    </ListRow>
  ));
}
