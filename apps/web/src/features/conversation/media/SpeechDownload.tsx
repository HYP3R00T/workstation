// The speech model's download as it goes: a thin line, and under it how much is there and how long it still takes.
import { useDownloaded, useMedia } from "@/state/core/media.ts";

export function SpeechDownload() {
  const share = useMedia()?.builtIn?.getting ?? 0;
  const said = useDownloaded();
  return (
    <div className="flex flex-col gap-1.5 pt-1.5">
      <div
        role="progressbar"
        aria-label="Speech model"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(share * 100)}
        aria-valuetext={said}
        className="h-0.5 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          className="h-full origin-left rounded-full bg-[var(--level-0)] transition-transform duration-700 ease-linear"
          style={{ transform: `scaleX(${share})` }}
        />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">{said}</span>
    </div>
  );
}
