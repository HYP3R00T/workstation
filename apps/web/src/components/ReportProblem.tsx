// "Report a problem", from Preferences or the palette: what Workstation says of itself, to read, copy and paste into
// GitHub's form. Nothing is sent from here.
import type { ProblemReport } from "@workstation/protocol";
import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Spinner,
} from "@workstation/ui";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { request } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

const open = createStore(false);

export const reportProblem = (): void => open.set(true);

export function ReportProblemDialog() {
  return (
    <Dialog open={open.use()} onOpenChange={(next) => open.set(next)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Report a problem</DialogTitle>
          <DialogDescription>
            Nothing is sent. Read it, copy it, and paste it into the form on
            GitHub, which everyone can see.
          </DialogDescription>
        </DialogHeader>
        <Report />
      </DialogContent>
    </Dialog>
  );
}

/** Read each time it opens. */
function Report() {
  const [report, setReport] = useState<ProblemReport>();
  const [problem, setProblem] = useState<string>();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void request<ProblemReport>("GET", "/api/report").then((done) =>
      done.ok ? setReport(done.value) : setProblem(done.problem),
    );
  }, []);
  if (problem !== undefined) return <ErrorLine>{problem}</ErrorLine>;
  if (report === undefined) return <Spinner />;
  return (
    <>
      <CodeBlock size="sm" aria-label="Report">
        <CodeBlockContent wrap className="max-h-[50vh] overflow-auto text-xs">
          {report.text}
        </CodeBlockContent>
      </CodeBlock>
      <DialogFooter>
        <Button
          variant="outline"
          onClick={() =>
            void navigator.clipboard
              .writeText(report.text)
              .then(() => setCopied(true))
          }
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={
            <a href={report.form} target="_blank" rel="noopener noreferrer" />
          }
        >
          <ExternalLinkIcon />
          Open the form
        </Button>
      </DialogFooter>
    </>
  );
}
