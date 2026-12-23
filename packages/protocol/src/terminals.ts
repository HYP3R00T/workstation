// Terminals on the owner's computer.
import { z } from "zod";

/** A shell the owner runs in Workstation's terminal panel, on Core's machine. */
export const TerminalInfo = z.object({
  id: z.string(),
  /** The folder it started in. */
  cwd: z.string(),
  /** The shell's program, such as zsh. */
  shell: z.string(),
  /** The saved command it was opened to run, by name. */
  title: z.string().optional(),
  createdAt: z.number(),
  /** Its exit code once it has ended. */
  exitCode: z.number().int().optional(),
});

export type TerminalInfo = z.infer<typeof TerminalInfo>;

/** `POST /api/terminals`: a new shell, in `cwd` when given (else the owner's home), sized to the panel. */
export const CreateTerminal = z.object({
  cwd: z.string().optional(),
  /** A command to run in it once it starts, and the name its tab shows. */
  run: z
    .object({ command: z.string().min(1).max(2000), title: z.string().max(60) })
    .optional(),
  cols: z.number().int().min(2).max(1000),
  rows: z.number().int().min(1).max(1000),
});

export type CreateTerminal = z.infer<typeof CreateTerminal>;

/** `POST /api/terminals/:id/input`: keys typed into it. */
export const TerminalInput = z.object({ data: z.string().max(65536) });

export type TerminalInput = z.infer<typeof TerminalInput>;

/** `POST /api/terminals/:id/resize`. */
export const TerminalResize = z.object({
  cols: z.number().int().min(2).max(1000),
  rows: z.number().int().min(1).max(1000),
});

export type TerminalResize = z.infer<typeof TerminalResize>;

/** What a shell's live line says: what it wrote, and at last how it ended. */
export type TerminalEvent =
  | { type: "output"; data: string }
  | { type: "exit"; exitCode: number };
