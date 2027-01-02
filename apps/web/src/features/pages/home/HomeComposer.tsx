// The box on the home page: a message to Athena.

import type { ProviderState, Workspace } from "@workstation/protocol";
import { Button, ErrorLine, IconButton } from "@workstation/ui";
import { ArrowUpIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { ModelControl } from "@/features/agent/models/ModelControl.tsx";
import { settingOf } from "@/features/agent/models/ThinkingPicker.tsx";
import { SelectionChip } from "@/features/apps/studios/SelectionChip.tsx";
import {
  dropSelection,
  useSelection,
} from "@/features/apps/studios/selection.ts";
import { Removable } from "@/features/conversation/chat/composer/AttachedRow.tsx";
import { IMAGE_TYPES } from "@/features/conversation/chat/composer/composer-images.ts";
import { useAttached } from "@/features/conversation/chat/composer/use-attached.ts";
import { DictateButton } from "@/features/conversation/media/DictateButton.tsx";
import { call } from "@/lib/api.ts";
import {
  dropMessage,
  HOME,
  useGivenText,
  useMessageDraft,
} from "@/state/drafts/message-drafts.ts";
import { KEPT_BOX } from "@/state/drafts/typed.ts";

/** The composer on the horizon: a message to Athena. Enter hands it to her and opens her conversation. */
export function HomeComposer({
  workspace,
  providers,
  onOpen,
}: {
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
  onOpen: (id: number) => void;
}) {
  const [draft, setText] = useMessageDraft(HOME);
  const { text } = draft;
  useGivenText(HOME, setText);
  const selection = useSelection();
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const {
    attached: images,
    reading,
    attach,
    remove,
  } = useAttached(HOME, draft, setProblem);
  const coordinator = workspace?.coordinator;
  const name = workspace?.profile.name ?? "Athena";
  const send = async () => {
    const message = text.trim();
    if (message === "" || sending || reading || coordinator === undefined)
      return;
    setSending(true);
    setProblem(undefined);
    const attached = images.map(({ mimeType, data }) => ({ mimeType, data }));
    const failed = await call(
      "POST",
      `/api/conversations/${coordinator}/messages`,
      {
        clientId: crypto.randomUUID(),
        text: message,
        ...(attached.length === 0 ? {} : { images: attached }),
        ...(selection === undefined ? {} : { selection }),
      },
    );
    setSending(false);
    if (failed !== undefined) return setProblem(failed);
    dropMessage(HOME);
    dropSelection();
    onOpen(coordinator);
  };
  return (
    <div className="w-full max-w-2xl">
      <div className="rounded-[20px] bg-card/95 p-2.5 ring-1 ring-border/60">
        <textarea
          ref={box}
          data-focus="chatInput"
          {...KEPT_BOX}
          aria-label={`Message ${name}`}
          rows={2}
          value={text}
          placeholder={`Ask ${name}…`}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          className="block max-h-[40svh] min-h-14 w-full resize-none bg-transparent px-2.5 py-1.5 text-(length:--chat-text) outline-none field-sizing-content placeholder:text-muted-foreground"
        />
        {selection === undefined ? null : (
          <div className="px-2 pb-1.5">
            <Removable label="Leave out the selection" onRemove={dropSelection}>
              <SelectionChip selection={selection} />
            </Removable>
          </div>
        )}
        {images.length === 0 ? null : (
          <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
            {images.map((image) => (
              <button
                type="button"
                key={image.id}
                aria-label="Remove this image"
                onClick={() => remove(image.id)}
                className="size-12 overflow-hidden rounded-lg ring-1 ring-border"
              >
                <img
                  src={image.url}
                  alt=""
                  className="size-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1">
          <IconButton label="Add" onClick={() => picker.current?.click()}>
            <PlusIcon />
          </IconButton>
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            className="hidden"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void attach(files.filter(({ type }) => IMAGE_TYPES.has(type)));
            }}
          />
          <span className="flex-1" />
          {images.length > 0 &&
          workspace?.conversations.find((item) => item.id === coordinator)
            ?.controls?.images === false ? (
            <span role="status" className="text-xs text-warning">
              This model can't see pictures.
            </span>
          ) : null}
          <ModelControl
            state={settingOf(
              providers,
              workspace?.conversations.find((item) => item.id === coordinator),
            )}
            conversation={coordinator}
          />
          <DictateButton
            onText={(said) => {
              setText((now) =>
                now === "" || /\s$/.test(now) ? now + said : `${now} ${said}`,
              );
              box.current?.focus();
            }}
            onProblem={setProblem}
          />
          <Button
            size="icon-sm"
            className="rounded-full"
            aria-label="Send"
            disabled={
              text.trim() === "" ||
              sending ||
              reading ||
              coordinator === undefined
            }
            onClick={() => void send()}
          >
            <ArrowUpIcon />
          </Button>
        </div>
      </div>
      <ErrorLine className="mt-2 text-center">{problem}</ErrorLine>
    </div>
  );
}
