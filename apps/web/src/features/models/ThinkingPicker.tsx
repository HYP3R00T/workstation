// The composer's thinking level: how hard the model thinks before answering. It lists only the levels Pi says the
// model in use supports; a model that does not think shows that and offers nothing.
import type { ProviderState } from "@workstation/protocol";
import { BrainIcon, CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { call } from "@/lib/api.ts";
import { thinkingLabel } from "./thinking.ts";

export function chooseThinking(level: string) {
  return call("PUT", "/api/thinking", { level });
}

export function ThinkingPicker({
  state,
}: {
  state: ProviderState | undefined;
}) {
  const levels = state?.thinkingLevels ?? [];
  const thinks = levels.some((level) => level !== "off");
  const trigger = (
    <Button
      variant="ghost"
      size="xs"
      title={
        thinks
          ? "How hard the model thinks before answering"
          : "This model does not think before answering"
      }
      disabled={!thinks}
      className="font-normal text-muted-foreground hover:text-foreground"
    />
  );
  const label = thinkingLabel(state?.thinkingLevel ?? "off");
  if (!thinks) {
    return (
      <Button {...trigger.props}>
        <BrainIcon />
        <span className="hidden sm:inline">{label}</span>
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>
        <BrainIcon />
        <span className="hidden sm:inline">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Thinking</DropdownMenuLabel>
          {levels.map((level) => (
            <DropdownMenuItem
              key={level}
              onClick={() => void chooseThinking(level)}
            >
              {thinkingLabel(level)}
              {level === state?.thinkingLevel ? (
                <CheckIcon className="ml-auto" />
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
