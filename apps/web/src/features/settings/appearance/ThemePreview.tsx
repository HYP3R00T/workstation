// A theme as a small picture of the window in its colours.
import type { Theme } from "@workstation/protocol/themes";

export function ThemePreview({ theme }: { theme: Theme }) {
  const p = theme.palette;
  return (
    <div
      aria-hidden="true"
      className="flex h-20 gap-1 overflow-hidden rounded-md p-1"
      style={{ background: p.surface }}
    >
      <div className="flex w-1/4 flex-col gap-1 p-1">
        <span
          className="h-1.5 w-3/4 rounded-full"
          style={{ background: p.muted, opacity: 0.6 }}
        />
        <span className="h-2.5 rounded" style={{ background: p.raised }} />
        <span
          className="h-1.5 w-2/3 rounded-full"
          style={{ background: p.muted, opacity: 0.4 }}
        />
      </div>
      <div
        className="flex flex-1 flex-col gap-1.5 rounded p-1.5"
        style={{ background: p.base, border: `1px solid ${p.border}` }}
      >
        <span
          className="ml-auto h-2.5 w-1/2 rounded-full"
          style={{ background: p.raised }}
        />
        <span
          className="h-1.5 w-11/12 rounded-full"
          style={{ background: p.text, opacity: 0.8 }}
        />
        <span
          className="h-1.5 w-3/4 rounded-full"
          style={{ background: p.muted, opacity: 0.7 }}
        />
        <span
          className="mt-auto ml-auto h-2.5 w-5 rounded-full"
          style={{ background: p.accent }}
        />
      </div>
    </div>
  );
}
