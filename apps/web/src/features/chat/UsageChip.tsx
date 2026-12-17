import type { UsageSummary } from "@workstation/protocol";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workstation/ui";
import { CoinsIcon } from "lucide-react";

/** 1234 as "1.2k", 1234567 as "1.2M". */
export function shortCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${(count / 1000).toFixed(1)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export function money(cost: number): string {
  return `$${cost.toFixed(cost < 1 ? 4 : 2)}`;
}

/** What this conversation has spent, as a chip in the setup sidebar's header; its tooltip breaks it down by kind of token and by model. */
export function UsageChip({ usage }: { usage: UsageSummary }) {
  const { total } = usage;
  const rows: [string, number][] = [
    ["Input", total.input],
    ["Output", total.output],
    ["Cache read", total.cacheRead],
    ["Cache write", total.cacheWrite],
  ];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label="Usage of this conversation"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted/60 px-2.5 py-0.5 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground"
          />
        }
      >
        <CoinsIcon className="size-3" />
        {shortCount(total.totalTokens)}
        {total.cost > 0 ? ` · ${money(total.cost)}` : ""}
      </TooltipTrigger>
      <TooltipContent side="top" className="block text-xs">
        <table className="tabular-nums">
          <tbody>
            {rows.map(([name, count]) => (
              <tr key={name}>
                <td className="pr-4">{name}</td>
                <td className="text-right">{count.toLocaleString()}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className="pr-4">Total</td>
              <td className="text-right">
                {total.totalTokens.toLocaleString()}
              </td>
            </tr>
            {total.cost > 0 ? (
              <tr>
                <td className="pr-4">Cost</td>
                <td className="text-right">{money(total.cost)}</td>
              </tr>
            ) : null}
            {Object.entries(usage.models).map(([model, spent]) => (
              <tr key={model} className="opacity-80">
                <td className="pt-1 pr-4">{model}</td>
                <td className="pt-1 text-right">
                  {shortCount(spent.totalTokens)}
                  {spent.cost > 0 ? ` · ${money(spent.cost)}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TooltipContent>
    </Tooltip>
  );
}
