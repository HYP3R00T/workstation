// The levels a setting can be set at, and when a change takes effect, as one small info icon beside its title: the
// detail is a tooltip, not a row of chips on every line.
import {
  SCOPE_TITLES,
  type SettingApplies,
  type SettingScope,
} from "@workstation/protocol/settings";
import { InfoIcon } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";

const APPLIES: Partial<Record<SettingApplies, string>> = {
  restart: "Takes effect when Core starts",
  creation: "Applies to new conversations",
};

export function ScopeBadges({
  scopes,
  applies,
}: {
  scopes: readonly SettingScope[] | undefined;
  applies?: SettingApplies | undefined;
}) {
  const note = applies === undefined ? undefined : APPLIES[applies];
  const lines = [
    ...(scopes === undefined || scopes.length === 0
      ? []
      : [
          `Can be set for: ${scopes.map((scope) => SCOPE_TITLES[scope]).join(", ")}`,
        ]),
    ...(note === undefined ? [] : [note]),
  ];
  if (lines.length === 0) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={lines.join(". ")}
            className="inline-flex text-muted-foreground"
          />
        }
      >
        <InfoIcon className="size-3.5" />
      </TooltipTrigger>
      <TooltipContent>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}
