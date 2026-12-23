// Preferences › About, trying a change to Workstation before it is in the one that runs: what is made now, opening it,
// and making one from a folder of source. Core makes them (apps/core/src/previews).
import {
  COPY_GETS,
  type Preview,
  type PreviewLink,
  type PreviewList,
  type StartPreview,
} from "@workstation/protocol";
import {
  Button,
  IconButton,
  Section,
  SettingsGroup,
  Spinner,
} from "@workstation/ui";
import { EyeIcon, ServerIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { call, request } from "@/lib/api.ts";
import { desktopApp } from "@/lib/desktop-app.ts";
import { useFetched } from "@/lib/use-fetched.ts";

const nameOf = (folder: string) => folder.split(/[\\/]/).at(-1) ?? folder;

const saidOf = ({ kind, signedIn, state, problem }: Preview): string =>
  state === "making"
    ? "Being made. The first time takes some minutes."
    : state === "failed"
      ? (problem ?? "It could not be made.")
      : kind === "page"
        ? "Your conversations, in the changed page. It reads and chats, no more."
        : signedIn
          ? "A copy of your data. It spends from your plans, and project folders are the real ones."
          : "A copy of your data, without your models. Project folders are the real ones.";

export function Previews() {
  const { value, reload } = useFetched<PreviewList>("/api/previews", 2000);
  const [problem, setProblem] = useState<string>();
  const [link, setLink] = useState<string>();
  const [asking, setAsking] = useState<ConfirmSpec>();
  if (value === undefined) return null;
  const { previews, folders } = value;
  if (previews.length === 0 && folders.length === 0) return null;
  const act = async (work: Promise<string | undefined>) => {
    setProblem(await work);
    reload();
  };
  const start = (body: StartPreview): undefined =>
    void act(call("POST", "/api/previews", body));
  const open = async (id: string) => {
    // Opened at once, as a browser holds back a window that comes later. The desktop app has a window for previews.
    const tab =
      desktopApp === undefined ? window.open("", "_blank") : undefined;
    const answer = await request<PreviewLink>(
      "POST",
      `/api/previews/${id}/open`,
    );
    setProblem(answer.ok ? undefined : answer.problem);
    if (!answer.ok) tab?.close();
    else if (tab === undefined) window.open(answer.value.url);
    else if (tab === null) setLink(answer.value.url);
    else {
      tab.opener = null;
      tab.location.href = answer.value.url;
    }
  };
  return (
    <Section
      title="Previews"
      info="Try a change before you update. They end by themselves when unused."
    >
      <SettingsGroup>
        {previews.map((preview) => (
          <Fact
            key={preview.id}
            title={`${preview.kind === "page" ? "Page" : "Workstation"} from ${nameOf(preview.folder)}${preview.branch === undefined ? "" : `, ${preview.branch}`}`}
            action={
              <span className="inline-flex items-center gap-1">
                {preview.state === "making" ? <Spinner /> : null}
                {preview.state === "ready" ? (
                  <Button size="sm" onClick={() => void open(preview.id)}>
                    <EyeIcon />
                    Open preview
                  </Button>
                ) : null}
                <IconButton
                  label="End preview"
                  onClick={() =>
                    void act(call("DELETE", `/api/previews/${preview.id}`))
                  }
                >
                  <XIcon />
                </IconButton>
              </span>
            }
          >
            {saidOf(preview)}
          </Fact>
        ))}
        {folders.map((folder) => (
          <Fact
            key={folder}
            title={nameOf(folder)}
            action={
              <span className="inline-flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => start({ folder, kind: "page" })}
                >
                  <EyeIcon />
                  Page
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setAsking({
                      title: `Start a copy from ${nameOf(folder)}?`,
                      description: COPY_GETS,
                      confirm: "Start",
                      run: async () => start({ folder, kind: "core" }),
                    })
                  }
                >
                  <ServerIcon />
                  Whole copy
                </Button>
              </span>
            }
          >
            {folder}
          </Fact>
        ))}
      </SettingsGroup>
      <ConfirmDialog spec={asking} onClose={() => setAsking(undefined)} />
      {problem === undefined ? null : (
        <p className="text-sm text-destructive">{problem}</p>
      )}
      {link === undefined ? null : (
        <a
          className="text-sm underline"
          href={link}
          target="_blank"
          rel="noopener"
        >
          Open the preview
        </a>
      )}
    </Section>
  );
}
