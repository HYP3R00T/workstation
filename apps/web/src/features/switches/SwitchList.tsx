// The one list of switches, for tools, skills and agents at every level: folding groups with a switch for all of each,
// and a row for each thing with its own. A row is a plain switch, or, at a level that can also follow the machine (a
// project), a choice of Computer, On and Off. switches.ts says where a change goes.
import { ListRow, SettingSelect, SwitchGroup } from "@workstation/ui";
import type { ComponentProps, ReactNode } from "react";
import type { SwitchChange } from "./switches.ts";

type RowProps = ComponentProps<typeof ListRow>;

export type SwitchItem = {
  name: string;
  /** Tells apart two with one name (a skill found in two folders). */
  key?: string;
  label: string;
  on: boolean;
  /** It has no working switch: it is shown, but its group neither counts nor changes it. */
  fixed?: boolean;
  /** It is on or off with what brought it, such as a plugin: no switch, and not counted. */
  bare?: boolean;
  /** The level's own value beside the machine's: the row offers to follow the machine. */
  follow?: { own: boolean | undefined; machine: boolean };
  /** What the switch is called for screen readers, when the label is not enough. */
  switchLabel?: string;
  /** Anything else the row shows: a hint, a badge, content it opens to. */
  row?: Omit<RowProps, "title" | "switchProps">;
};

export type SwitchItems = {
  id: string;
  title: string;
  icon?: ReactNode;
  hint?: string | undefined;
  muted?: boolean;
  items: readonly SwitchItem[];
  /** The items to draw, when a filter hides some; the count and the group's switch still mean all of them. */
  shown?: readonly SwitchItem[];
};

/** How many of the items that have a switch are on. */
export function countOn(items: readonly SwitchItem[]): {
  on: number;
  of: number;
} {
  const own = items.filter((item) => item.fixed !== true && item.bare !== true);
  return { on: own.filter((item) => item.on).length, of: own.length };
}

export function SwitchList({
  id,
  noun,
  where = "",
  groups,
  onChange,
}: {
  /** Names the list where the open groups are remembered. */
  id: string;
  /** What is switched, for screen readers: "tools". */
  noun: string;
  /** Where the switches count, for screen readers: " on the machine". */
  where?: string;
  groups: readonly SwitchItems[];
  onChange: (change: SwitchChange) => void;
}) {
  return (
    <div className="flex flex-col">
      {groups.map((group) => (
        <SwitchGroup
          key={group.id}
          id={`${id}:${group.id}`}
          title={group.title}
          icon={group.icon}
          hint={group.hint}
          muted={group.muted}
          {...countOn(group.items)}
          label={`${group.title} ${noun}`}
          switchLabel={`All ${group.title} ${noun}${where}`}
          {...(group.items.length > 0 && group.items.every((item) => item.bare)
            ? {}
            : {
                onToggle: (on: boolean) =>
                  onChange(
                    Object.fromEntries(
                      group.items
                        .filter(
                          (item) => item.fixed !== true && item.bare !== true,
                        )
                        .map((item) => [item.name, on]),
                    ),
                  ),
              })}
        >
          <SwitchRows
            items={group.shown ?? group.items}
            indent={1}
            onChange={onChange}
          />
        </SwitchGroup>
      ))}
    </div>
  );
}

/** The rows alone, for a list without groups. */
export function SwitchRows({
  items,
  indent = 0,
  onChange,
}: {
  items: readonly SwitchItem[];
  indent?: 0 | 1;
  onChange: (change: SwitchChange) => void;
}) {
  return items.map((item) => {
    const { follow } = item;
    return (
      <ListRow
        key={item.key ?? item.name}
        indent={indent}
        {...item.row}
        title={item.label}
        {...(item.bare === true
          ? {}
          : follow === undefined
            ? {
                switchProps: {
                  checked: item.on,
                  disabled: item.fixed === true,
                  label: item.switchLabel ?? item.label,
                  onChange: (on) => onChange({ [item.name]: on }),
                },
              }
            : {
                trailing: (
                  <FollowSelect
                    label={item.label}
                    {...follow}
                    onChange={(value) => onChange({ [item.name]: value })}
                  />
                ),
              })}
      />
    );
  });
}

const MACHINE = "machine";

function FollowSelect({
  label,
  own,
  machine,
  onChange,
}: {
  label: string;
  own: boolean | undefined;
  machine: boolean;
  onChange: (value: boolean | null) => void;
}) {
  return (
    <div className="w-40 shrink-0">
      <SettingSelect
        label={label}
        value={own === undefined ? MACHINE : String(own)}
        items={[
          { value: MACHINE, label: `Computer (${machine ? "On" : "Off"})` },
          { value: "true", label: "On" },
          { value: "false", label: "Off" },
        ]}
        onChange={(next) => onChange(next === MACHINE ? null : next === "true")}
      />
    </div>
  );
}
