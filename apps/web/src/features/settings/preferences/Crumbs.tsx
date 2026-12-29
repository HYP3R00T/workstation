// Where a page of Preferences is, in its header: This computer / Abilities / Skills.
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import { PageStart } from "@workstation/ui";
import { Fragment } from "react";
import { GROUP_TITLES } from "./group-titles.ts";

export function crumbsOf(
  tab: PreferenceTab,
  coordinator: string | undefined,
): string[] {
  const { title, group } = PREFERENCE_TABS.find(({ id }) => id === tab) ?? {
    title: tab,
    group: "about",
  };
  const name = tab === "coordinator" ? (coordinator ?? title) : title;
  switch (group) {
    case "about":
      return [name];
    case "abilities":
      return [GROUP_TITLES.computer, GROUP_TITLES.abilities, name];
    default:
      return [GROUP_TITLES[group], name];
  }
}

export function Crumbs({ items }: { items: readonly string[] }) {
  const last = items.at(-1);
  return (
    <>
      <PageStart />
      {items.slice(0, -1).map((item) => (
        <Fragment key={item}>
          <span className="shrink-0 text-sm text-muted-foreground max-[900px]:hidden">
            {item}
          </span>
          <span className="text-sm text-muted-foreground/60 max-[900px]:hidden">
            /
          </span>
        </Fragment>
      ))}
      <h1 className="truncate text-sm font-medium">{last}</h1>
    </>
  );
}
