// What the parts of the conversation list pass each other.

import type { Project, Section } from "@workstation/protocol";
import type { ReactNode } from "react";
import type { ConfirmSpec, FormSpec } from "@/components/dialogs.tsx";

export type Actions = {
  /** Shows a conversation, in the main pane or, with `side`, beside it. */
  open: (id: number, side?: boolean) => void;
  /** Opens a project's coordinator conversation, making it the first time; with `side`, beside the main pane. */
  openCoordinator: (project: Project, side?: boolean) => void;
  /** In a section, or outside every project when undefined. */
  newConversation: (section: Section | undefined) => void;
  /** Opens the project dialog: a new project when undefined. */
  editProject: (project: Project | undefined) => void;
  form: (spec: FormSpec) => void;
  confirm: (spec: ConfirmSpec) => void;
  /** Conversations that finished while you looked elsewhere. */
  unread: ReadonlySet<number>;
};

/** One menu, drawn both as a dropdown and as a context menu. */
export type Entry =
  | { kind: "label"; label: string }
  | { kind: "separator" }
  | {
      kind: "item";
      label: string;
      run: () => void;
      destructive?: boolean;
      icon?: ReactNode;
    }
  | {
      kind: "submenu";
      label: string;
      items: { key: string; label: string; run: () => void }[];
    };
