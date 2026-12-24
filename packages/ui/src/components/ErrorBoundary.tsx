import { RefreshCwIcon, RotateCwIcon } from "lucide-react";
// A part of the screen that failed to draw shows a short message with Try again, Reload and Copy error, and Core logs
// it; the rest of the app keeps working. Without this, one throw while drawing blanks the whole window.
import { Component, type ErrorInfo, type ReactNode } from "react";
import { cn } from "../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { IconButton } from "./IconButton.tsx";

type Props = {
  /** Which part this is, for the log and the message: app, main, sidebar, panel. */
  where: string;
  children: ReactNode;
  className?: string;
  /** Drawn instead of the message when the part fails, such as the plain version of something custom. */
  fallback?: ReactNode;
};
type State = { error: Error | undefined; copied: boolean };

/** Tells Core what failed. A page that cannot reach Core puts its own way here. */
export const errorReports = {
  send: (error: { where: string; message: string; stack: string }): void => {
    void fetch("/api/client-errors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(error),
    }).catch(() => undefined);
  },
};

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: undefined, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = `${error.stack ?? ""}\n${info.componentStack ?? ""}`.slice(
      0,
      8000,
    );
    errorReports.send({
      where: this.props.where,
      message: String(error.message).slice(0, 2000),
      stack,
    });
  }

  override render() {
    const { error, copied } = this.state;
    if (error === undefined) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    const text = `${error.message}\n\n${error.stack ?? ""}`;
    return (
      <div
        role="alert"
        className={cn(
          "flex h-full min-h-32 flex-col items-center justify-center gap-3 p-6 text-center",
          this.props.className,
        )}
      >
        <p className="text-sm font-medium text-foreground">
          This part of the window failed to draw.
        </p>
        <p className="max-w-md text-xs break-words text-muted-foreground">
          {error.message}
        </p>
        <div className="flex gap-2">
          <IconButton
            label="Try again"
            onClick={() => this.setState({ error: undefined, copied: false })}
          >
            <RotateCwIcon />
          </IconButton>
          <IconButton
            label="Reload the window"
            variant="outline"
            onClick={() => window.location.reload()}
          >
            <RefreshCwIcon />
          </IconButton>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(text)
                .then(() => this.setState({ copied: true }))
            }
          >
            {copied ? "Copied" : "Copy error"}
          </Button>
        </div>
      </div>
    );
  }
}
