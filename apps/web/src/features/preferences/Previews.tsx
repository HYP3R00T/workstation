// Preferences › About, trying a change to Workstation's page before it is in the one that runs: what is made now, opening
// it, and making one from a folder of source. Core makes them (apps/core/src/previews).
import type { Preview, PreviewList, StartPreview } from "@workstation/protocol";
import {
  Button,
  IconButton,
  Section,
  SettingsGroup,
  Spinner,
} from "@workstation/ui";
import { EyeIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { openPreview } from "@/state/previews.ts";

const nameOf = (folder: string) => folder.split(/[\\/]/).at(-1) ?? folder;

const saidOf = ({ state, problem }: Preview): string =>
  state === "making"
    ? "Being made. The first time takes some minutes."
    : state === "failed"
      ? (problem ?? "It could not be made.")
      : "Your conversations, in the changed page. It reads and chats, no more.";

export function Previews() {
  const { value, reload } = useFetched<PreviewList>("/api/previews", 2000);
  const [problem, setProblem] = useState<string>();
  const [link, setLink] = useState<string>();
  if (value === undefined) return null;
  const { previews, folders } = value;
  if (previews.length === 0 && folders.length === 0) return null;
  const act = async (work: Promise<string | undefined>) => {
    setProblem(await work);
    reload();
  };
  const start = (body: StartPreview) =>
    act(call("POST", "/api/previews", body));
  const open = async (id: string) => {
    const { problem, link } = await openPreview(id);
    setProblem(problem);
    setLink(link);
  };
  return (
    <Section
      title="Previews"
      info="Try a changed page before you update. They end by themselves when unused."
    >
      <SettingsGroup>
        {previews.map((preview) => (
          <Fact
            key={preview.id}
            title={`Page from ${nameOf(preview.folder)}${preview.branch === undefined ? "" : `, ${preview.branch}`}`}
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
              <Button
                variant="outline"
                size="sm"
                onClick={() => void start({ folder })}
              >
                <EyeIcon />
                Preview
              </Button>
            }
          >
            {folder}
          </Fact>
        ))}
      </SettingsGroup>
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
