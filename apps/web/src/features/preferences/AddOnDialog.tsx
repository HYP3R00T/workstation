// An add-on from a link: what it holds and asks for before it is installed, or what an update changes.
import { type AddOnLook, STUDIO_PARTS } from "@workstation/protocol";
import { DialogShell, InfoTip, Input, Label, Spinner } from "@workstation/ui";
import { KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Lines } from "@/features/chat/ChangesDialog.tsx";
import { refreshStudios } from "@/features/studios/runtime.ts";
import { request } from "@/lib/api.ts";
import { notify } from "@/state/notice.ts";

export function AddOnDialog({
  update,
  onClose,
}: {
  /** The add-on to look for an update of; a new one without it. */
  update?: { id: string; name: string };
  onClose: () => void;
}) {
  const [link, setLink] = useState("");
  const [look, setLook] = useState<AddOnLook>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(update !== undefined);
  const field = useId();
  const id = update?.id;
  // Looks once, when it opens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: onClose is new each time
  useEffect(() => {
    if (id === undefined) return;
    void request<{ look?: AddOnLook }>(
      "POST",
      `/api/studios/${id}/update/look`,
    ).then((answer) => {
      setBusy(false);
      if (!answer.ok) setProblem(answer.problem);
      else if (answer.value.look === undefined) {
        notify({ text: "Up to date." });
        onClose();
      } else setLook(answer.value.look);
    });
  }, [id]);
  const submit = async () => {
    setBusy(true);
    setProblem(undefined);
    if (look === undefined) {
      const answer = await request<AddOnLook>("POST", "/api/add-ons/look", {
        link,
      });
      if (answer.ok) setLook(answer.value);
      else setProblem(answer.problem);
      return setBusy(false);
    }
    const answer = await request("POST", "/api/add-ons", { mark: look.mark });
    setBusy(false);
    await refreshStudios();
    if (answer.ok) return onClose();
    setProblem(answer.problem);
    // A look is good for one try.
    if (update === undefined) setLook(undefined);
  };
  return (
    <DialogShell
      open
      onClose={onClose}
      size="lg"
      title={
        update !== undefined
          ? `Update ${update.name}`
          : look === undefined
            ? "Add from a link"
            : `Install ${look.name}?`
      }
      submitLabel={
        look === undefined
          ? "Look"
          : update === undefined
            ? "Install"
            : "Update"
      }
      busy={busy || (update !== undefined && look === undefined)}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={submit}
    >
      {look !== undefined ? (
        <Look look={look} />
      ) : update !== undefined ? (
        busy ? (
          <Spinner className="mx-auto my-3" />
        ) : null
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor={field}>
            Link
            <InfoTip label="About the link">
              A git repository, or a folder in one. You see what it holds first.
            </InfoTip>
          </Label>
          <Input
            id={field}
            value={link}
            autoFocus
            placeholder="https://github.com/owner/add-on"
            onChange={(event) => setLink(event.target.value)}
          />
        </div>
      )}
    </DialogShell>
  );
}

function Look({ look }: { look: AddOnLook }) {
  const { update } = look;
  const asks = update === undefined ? look.asks : update.asksNew;
  return (
    <div className="flex min-w-0 flex-col gap-3 text-sm">
      {look.description === "" ? null : <p>{look.description}</p>}
      <p className="text-xs break-all text-muted-foreground">
        {[
          look.version,
          look.url,
          look.path,
          look.ref,
          look.commit.slice(0, 10),
          `${look.files} files`,
          `${Math.max(1, Math.round(look.size / 1024))} KB`,
        ]
          .filter((item) => item !== undefined)
          .join(" · ")}
      </p>
      {look.parts.length === 0 ? null : (
        <p className="text-xs">
          {look.parts.map((part) => STUDIO_PARTS[part]).join(" · ")}
          {look.runs ? " · Runs code on this computer" : ""}
        </p>
      )}
      {update !== undefined && asks.length === 0 ? null : (
        <ul
          aria-label={update === undefined ? "What it asks for" : "New asks"}
          className="flex flex-col gap-1"
        >
          {(asks.length === 0 ? ["Only its own code and data"] : asks).map(
            (words) => (
              <li key={words} className="flex items-start gap-1.5">
                <KeyRoundIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                {words}
              </li>
            ),
          )}
        </ul>
      )}
      {look.notes.map((note) => (
        <p key={note} className="flex items-start gap-1.5 text-xs">
          <TriangleAlertIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
          {note}
        </p>
      ))}
      {update === undefined ? null : (
        <>
          <p className="text-xs text-muted-foreground">
            {update.files
              .map(({ path, kind }) =>
                kind === "changed" ? path : `${path} (${kind})`,
              )
              .join(", ")}
          </p>
          <Lines diff={update.diff} />
        </>
      )}
    </div>
  );
}
