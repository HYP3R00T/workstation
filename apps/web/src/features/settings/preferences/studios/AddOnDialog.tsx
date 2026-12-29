// An add-on from a link: what it holds and asks for before it is installed, or what an update changes.
import {
  type AddOnChoice,
  type AddOnList,
  type AddOnLook,
  type LookAtLink,
  STUDIO_PARTS,
} from "@workstation/protocol";
import {
  Button,
  DialogShell,
  IconButton,
  InfoTip,
  Input,
  Label,
  ListRow,
  Spinner,
} from "@workstation/ui";
import {
  BookmarkIcon,
  KeyRoundIcon,
  SearchIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { refreshStudios } from "@/features/apps/studios/runtime.ts";
import { Lines } from "@/features/conversation/chat/changes/DiffLines.tsx";
import { request } from "@/lib/api.ts";
import { sizeText } from "@/lib/size.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { notify } from "@/state/news/notice.ts";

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
  /** What the look is at: also the folder chosen in it, and whether with their sign-in. */
  const [asked, setAsked] = useState<LookAtLink>();
  const [choices, setChoices] = useState<AddOnChoice[]>();
  /** Nothing was found without a sign-in. */
  const [isShut, setShut] = useState(false);
  const { value: list, reload } = useFetched<AddOnList>(
    update === undefined ? "/api/add-ons" : undefined,
  );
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
  const lookAt = async (what: LookAtLink) => {
    setBusy(true);
    setProblem(undefined);
    setShut(false);
    setChoices(undefined);
    setAsked(what);
    setLink(what.link);
    const answer = await request<AddOnLook | { choices: AddOnChoice[] }>(
      "POST",
      "/api/add-ons/look",
      what,
    );
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer.problem);
      setShut(answer.status === 404 && what.signIn !== true);
    } else if ("choices" in answer.value) setChoices(answer.value.choices);
    else setLook(answer.value);
  };
  const keep = async (repositories: string[]) => {
    const answer = await request("PUT", "/api/add-ons", { repositories });
    setProblem(answer.ok ? undefined : answer.problem);
    reload();
  };
  const kept = list?.repositories ?? [];
  const typed = link.trim();
  const submit = async () => {
    if (look === undefined) return lookAt({ link: typed });
    setBusy(true);
    setProblem(undefined);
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
          <div className="flex items-center gap-1">
            <Input
              id={field}
              value={link}
              autoFocus
              placeholder="https://github.com/owner/add-on"
              onChange={(event) => {
                setLink(event.target.value);
                setShut(false);
                setChoices(undefined);
              }}
            />
            <IconButton
              type="button"
              label="Keep in the list"
              disabled={typed === "" || kept.includes(typed)}
              onClick={() => void keep([...kept, typed])}
            >
              <BookmarkIcon />
            </IconButton>
          </div>
          {isShut && asked !== undefined ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void lookAt({ ...asked, signIn: true })}
              >
                <KeyRoundIcon />
                Use my git sign-in
              </Button>
              <InfoTip label="About your sign-in">
                Only for this repository, now and when you look for its updates.
                It goes to its own site and nowhere else.
              </InfoTip>
            </div>
          ) : null}
          {choices !== undefined && asked !== undefined ? (
            <ul aria-label="Add-ons there" className="max-h-60 overflow-y-auto">
              {choices.map(({ folder, name, description }) => (
                <li key={folder}>
                  <ListRow
                    title={name}
                    meta={
                      <span className="font-sans">{description || folder}</span>
                    }
                    actions={
                      <IconButton
                        type="button"
                        label={`Look at ${name}`}
                        onClick={() => void lookAt({ ...asked, folder })}
                      >
                        <SearchIcon />
                      </IconButton>
                    }
                  />
                </li>
              ))}
            </ul>
          ) : kept.length === 0 ? null : (
            <ul
              aria-label="Your repositories"
              className="max-h-60 overflow-y-auto"
            >
              {kept.map((one) => (
                <li key={one}>
                  <ListRow
                    title={one.replace(/^https:\/\/(github\.com\/)?/, "")}
                    actions={
                      <>
                        <IconButton
                          type="button"
                          label={`Look at ${one}`}
                          onClick={() => void lookAt({ link: one })}
                        >
                          <SearchIcon />
                        </IconButton>
                        <IconButton
                          type="button"
                          label={`Take ${one} off the list`}
                          onClick={() =>
                            void keep(kept.filter((other) => other !== one))
                          }
                        >
                          <Trash2Icon />
                        </IconButton>
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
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
          sizeText(look.size),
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
