// The levels a setting can be set at, and when a change takes effect, as small badges beside its title.
import {
  SCOPE_TITLES,
  type SettingApplies,
  type SettingScope,
} from "@workstation/protocol/settings";
import { Badge } from "@/components/ui/badge.tsx";

const APPLIES: Partial<Record<SettingApplies, string>> = {
  restart: "When Core starts",
  creation: "New conversations",
};

export function ScopeBadges({
  scopes,
  applies,
}: {
  scopes: readonly SettingScope[] | undefined;
  applies?: SettingApplies | undefined;
}) {
  const note = applies === undefined ? undefined : APPLIES[applies];
  if ((scopes === undefined || scopes.length === 0) && note === undefined)
    return null;
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {scopes?.map((scope) => (
        <Badge
          key={scope}
          variant="outline"
          className="h-4 px-1.5 text-[10px] font-normal"
        >
          {SCOPE_TITLES[scope]}
        </Badge>
      ))}
      {note === undefined ? null : (
        <Badge
          variant="secondary"
          className="h-4 px-1.5 text-[10px] font-normal"
        >
          {note}
        </Badge>
      )}
    </span>
  );
}
