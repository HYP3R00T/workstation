// What the rows of a list of projects and conversations do, with the dialogs they open: the list beside a chat and Home
// both have them.
import type { Project } from "@workstation/protocol";
import { type ReactNode, useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
  FormDialog,
  type FormSpec,
} from "@/components/dialogs.tsx";
import { useUnreadSet } from "@/state/conversations/run-state.ts";
import {
  openConversation,
  openSpace,
  startDraft,
} from "@/state/window/tabs.ts";
import type { Actions } from "./list-types.ts";
import { ProjectDialog } from "./ProjectDialog.tsx";

export function useListActions(): { actions: Actions; dialogs: ReactNode } {
  const [form, setForm] = useState<FormSpec>();
  const [edited, setEdited] = useState<{ project: Project | undefined }>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const unread = useUnreadSet();
  return {
    actions: {
      open: openConversation,
      openProject: (project, behind) => openSpace(project.id, behind),
      newConversation: (section) => startDraft(section?.id),
      editProject: (project) => setEdited({ project }),
      form: setForm,
      confirm: setConfirm,
      unread,
    },
    dialogs: (
      <>
        <ProjectDialog
          open={edited !== undefined}
          project={edited?.project}
          onClose={() => setEdited(undefined)}
        />
        <FormDialog spec={form} onClose={() => setForm(undefined)} />
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
      </>
    ),
  };
}
