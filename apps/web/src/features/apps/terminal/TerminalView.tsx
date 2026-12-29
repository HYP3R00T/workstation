// One shell on Core's machine, drawn with xterm.js: what it writes arrives on a live line (all it has kept, then
// each new piece, so a reload loses nothing), keys go back as small posts, and it follows the panel's size.

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { call } from "@/lib/api.ts";
import { openLine } from "@/lib/live.ts";
import "@xterm/xterm/css/xterm.css";
import type { TerminalEvent } from "@workstation/protocol";
import { useEffect, useRef } from "react";

/** How often it looks for its shell again, a second apart, after the line is lost. */
const TRIES = 10;

/** The colours of the page around it, which xterm needs as plain values. */
function themeOf(element: HTMLElement) {
  const style = getComputedStyle(element);
  return {
    background: style.backgroundColor,
    foreground: style.color,
    cursor: style.color,
    selectionBackground: "rgba(128, 128, 128, 0.35)",
  };
}

export function TerminalView({
  id,
  shown,
  onExit,
}: {
  id: string;
  /** Whether its tab is the one in view: a hidden one keeps running and catches up when shown. */
  shown: boolean;
  onExit: (code: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const fit = useRef<FitAddon>(undefined);
  const term = useRef<Terminal>(undefined);
  const exited = useRef(onExit);
  exited.current = onExit;

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const terminal = new Terminal({
      fontFamily:
        'ui-monospace, "JetBrains Mono", "SF Mono", Menlo, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: false,
      scrollback: 5000,
      theme: themeOf(element),
    });
    const fitter = new FitAddon();
    terminal.loadAddon(fitter);
    terminal.open(element);
    term.current = terminal;
    fit.current = fitter;
    // Keys typed close together go in one post, in order.
    let pending = "";
    let sending: Promise<unknown> = Promise.resolve();
    const typed = terminal.onData((data) => {
      pending += data;
      sending = sending.then(() => {
        if (pending === "") return;
        const chunk = pending;
        pending = "";
        return call("POST", `/api/terminals/${id}/input`, { data: chunk });
      });
    });
    let lastSize = "";
    const resize = () => {
      if (element.offsetParent === null) return;
      try {
        fitter.fit();
      } catch {
        return;
      }
      const size = `${terminal.cols}x${terminal.rows}`;
      if (size === lastSize) return;
      lastSize = size;
      void call("POST", `/api/terminals/${id}/resize`, {
        cols: terminal.cols,
        rows: terminal.rows,
      });
    };
    const observer = new ResizeObserver(() => resize());
    observer.observe(element);
    resize();
    let unfollow = () => {};
    let again: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const follow = () => {
      unfollow = openLine<TerminalEvent>(`/api/terminals/${id}/stream`, {
        // Each connection starts with everything the shell has kept, so the screen starts again from blank.
        open: () => {
          tries = 0;
          terminal.reset();
        },
        event: (event) => {
          if (event.type === "output") terminal.write(event.data);
          if (event.type !== "exit") return;
          unfollow();
          exited.current(event.exitCode);
        },
        // A shell that ended with its Core is never found again.
        lost: () => {
          tries += 1;
          if (tries <= TRIES) again = setTimeout(follow, 1000);
        },
      });
    };
    follow();
    return () => {
      clearTimeout(again);
      unfollow();
      observer.disconnect();
      typed.dispose();
      terminal.dispose();
    };
  }, [id]);

  useEffect(() => {
    if (!shown) return;
    requestAnimationFrame(() => {
      try {
        fit.current?.fit();
      } catch {
        // Not laid out yet.
      }
      term.current?.focus();
    });
  }, [shown]);

  return (
    <div
      ref={host}
      className={
        shown
          ? "h-full min-h-0 w-full bg-background px-2 pt-1 text-foreground"
          : "hidden"
      }
    />
  );
}
