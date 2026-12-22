// The fields of the agent editor.

import type { ProjectColor } from "@workstation/protocol";
import { GlyphChoice, Hint, InfoTip } from "@workstation/ui";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import { useProjectColor } from "@/features/conversations/ProjectIcon.tsx";

export function Swatch({
  color,
  chosen,
}: {
  color: ProjectColor;
  chosen: boolean;
}) {
  const shade = useProjectColor(color);
  return (
    <GlyphChoice value={color} name={color} chosen={chosen} round>
      <span
        className="size-5 rounded-full border border-foreground/20"
        style={shade === undefined ? undefined : { backgroundColor: shade }}
      />
    </GlyphChoice>
  );
}

export function Field({
  label,
  tag,
  hint,
  problem,
  wide = false,
  children,
}: {
  label: string;
  tag: "Required" | "Optional";
  hint: string;
  problem?: string | undefined;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", wide && "col-span-full")}>
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        <InfoTip label={`About ${label}`}>{hint}</InfoTip>
        <span
          className={cn(
            "text-xs",
            tag === "Required" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {tag}
        </span>
      </div>
      {children}
      {problem === undefined ? null : (
        <p className="text-xs text-destructive">{problem}</p>
      )}
    </div>
  );
}

/** A set of choices as chips: each toggles; names the file has that are not offered show with a remove cross. */
export function Chips({
  groups,
  value,
  onChange,
  foreign,
  label,
}: {
  groups: { title: string; items: { value: string; label: string }[] }[];
  value: string[] | undefined;
  onChange: (next: string[] | undefined) => void;
  foreign: string[];
  label: string;
}) {
  const chosen = new Set(value ?? []);
  const toggle = (name: string) => {
    const next = new Set(chosen);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onChange(next.size === 0 ? undefined : [...next]);
  };
  const chip = (on: boolean) =>
    cn(
      "inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs transition-colors",
      on
        ? "bg-primary text-primary-foreground"
        : "bg-muted/70 text-foreground/80 hover:bg-muted",
    );
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      {groups.map((group) =>
        group.items.length === 0 ? null : (
          <div key={group.title} className="flex flex-wrap items-center gap-1">
            <span className="w-20 shrink-0 text-xs text-muted-foreground">
              {group.title}
            </span>
            {group.items.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={chosen.has(item.value)}
                className={chip(chosen.has(item.value))}
                onClick={() => toggle(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ),
      )}
      {foreign.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-1">
          <Hint
            label={
              "Names from the file that are not tools here; Core maps Claude's Read, Grep and Glob."
            }
            render={
              <span className="w-20 shrink-0 text-xs text-muted-foreground" />
            }
          >
            Other names
          </Hint>
          {foreign.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={`Remove ${name}`}
              className={chip(true)}
              onClick={() => toggle(name)}
            >
              {name}
              <XIcon className="size-3" />
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
