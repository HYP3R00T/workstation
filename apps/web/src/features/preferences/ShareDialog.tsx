// A studio's code for others: what would go, what to look at first, and the file of it.
import type { ShareLook, StudioInfo } from "@workstation/protocol";
import { DialogShell, InfoTip, Spinner } from "@workstation/ui";
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import { useFetched } from "@/lib/use-fetched.ts";

const size = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.ceil(bytes / 1000)} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

export function ShareDialog({
  studio,
  onClose,
}: {
  studio: StudioInfo;
  onClose: () => void;
}) {
  const path = `/api/studios/${studio.id}/share`;
  const { value: look, failed } = useFetched<ShareLook>(path);
  const bytes = look?.files.reduce((sum, file) => sum + file.size, 0) ?? 0;
  return (
    <DialogShell
      open
      size="lg"
      title={`Share ${studio.name}`}
      submitLabel="Save file"
      submitDisabled={look === undefined}
      {...(failed && { error: "It could not be checked." })}
      onSubmit={() => {
        const link = document.createElement("a");
        link.href = `${path}/${look?.mark}`;
        link.download = "";
        link.click();
        onClose();
      }}
      onClose={onClose}
    >
      {look === undefined ? (
        failed ? null : (
          <Spinner />
        )
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <ul aria-label="To look at first" className="flex flex-col gap-2">
            {look.notes.length === 0 ? (
              <li className="flex items-center gap-2">
                <CircleCheckIcon className="size-4 shrink-0" />
                Nothing private found
              </li>
            ) : null}
            {look.notes.map(({ words, places, more }) => (
              <li key={words} className="flex gap-2">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">
                  {words}
                  {places.map((place) => (
                    <code
                      key={place}
                      className="block text-xs break-all text-muted-foreground"
                    >
                      {place}
                    </code>
                  ))}
                  {more === 0 ? null : (
                    <span className="block text-xs text-muted-foreground">
                      and {more} more
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-start gap-1">
            <details className="min-w-0 flex-1">
              <summary className="cursor-pointer text-muted-foreground">
                {look.files.length} files · {size(bytes)}
              </summary>
              <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-xs text-muted-foreground">
                {look.files.map((file) => (
                  <li key={file.path} className="break-all">
                    {file.path}
                  </li>
                ))}
              </ul>
            </details>
            <InfoTip label="About sharing">
              Saves its code as a file, without your data and keys. Put it in a
              git repository, and its link installs it. Nothing is sent from
              here.
            </InfoTip>
          </div>
        </div>
      )}
    </DialogShell>
  );
}
