// When to use a tool, skill or studio, when not to, and what it goes well with.
import type { AbilityCard } from "@workstation/protocol";

export function AbilityCardRows({ card }: { card: AbilityCard | undefined }) {
  const rows = [
    ["Use it for", card?.use],
    ["Not for", card?.avoid],
    ["Goes with", card?.with?.join(", ")],
  ].filter(([, value]) => value !== undefined);
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs leading-relaxed">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
