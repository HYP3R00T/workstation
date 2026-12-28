// A document or a note that a search found, to read. Mounted once; opens on the one `openPage` names.
import type { SkillFileContent } from "@workstation/protocol";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ErrorLine,
} from "@workstation/ui";
import { useEffect, useRef } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { PlaceLine } from "@/components/OpenIn.tsx";
import { kindOf } from "@/lib/file-kinds.ts";
import { goToWords } from "@/lib/mark-words.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { openPage, wordsOf } from "@/state/conversations/search.ts";

export function PageDialog() {
  const page = openPage.use();
  const { value, failed } = useFetched<SkillFileContent>(
    page === undefined
      ? undefined
      : `/api/search/page?path=${encodeURIComponent(page.path)}`,
  );
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (page === undefined || value === undefined) return;
    // After the text is laid out.
    const frame = requestAnimationFrame(() => {
      const shown = view.current;
      if (shown?.firstElementChild != null)
        goToWords(shown, shown.firstElementChild, wordsOf(page.snippet));
    });
    return () => cancelAnimationFrame(frame);
  }, [page, value]);
  return (
    <Dialog
      open={page !== undefined}
      onOpenChange={(open) => {
        if (!open) openPage.set(undefined);
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col gap-2 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{page?.name}</DialogTitle>
          {page === undefined ? null : <PlaceLine path={page.path} />}
        </DialogHeader>
        <div ref={view} className="min-h-0 flex-1 overflow-y-auto">
          <div>
            {failed ? (
              <ErrorLine>This file could not be read.</ErrorLine>
            ) : value === undefined ? null : value.text === undefined ? (
              <p className="text-sm text-muted-foreground">
                This file is too large to show here.
              </p>
            ) : page !== undefined && kindOf(page.path) === "markdown" ? (
              <Markdown text={value.text} />
            ) : (
              <pre className="font-mono text-xs whitespace-pre-wrap">
                {value.text}
              </pre>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
