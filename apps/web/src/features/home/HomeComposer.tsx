// The box on the home page: a message to Athena.

import type { ProviderState, Workspace } from "@workstation/protocol";
import { Button, ErrorLine, IconButton } from "@workstation/ui";
import { ArrowUpIcon, PlusIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Removable } from "@/features/chat/AttachedRow.tsx";
import { type Attached, readImage } from "@/features/chat/composer-images.ts";
import { DictateButton } from "@/features/media/DictateButton.tsx";
import { ModelControl } from "@/features/models/ModelControl.tsx";
import { settingOf } from "@/features/models/ThinkingPicker.tsx";
import { SelectionChip } from "@/features/studios/SelectionChip.tsx";
import { dropSelection, useSelection } from "@/features/studios/selection.ts";
import { call } from "@/lib/api.ts";
import { takePrefill } from "@/state/prefill.ts";
import {
  KEPT_BOX,
  onGivenBack,
  useHoldsFiles,
  useKeepTyped,
} from "@/state/typed.ts";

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
  const [text, setText] = useState(() => takePrefill() ?? "");
  useKeepTyped(text);
  useEffect(
    () =>
      onGivenBack(() => {
        const back = takePrefill();
        if (back === undefined) return;
        setText((now) => (now.trim() === "" ? back : `${back}\n\n${now}`));
      }),
    [],
  );
  const [images, setImages] = useState<Attached[]>([]);
  useHoldsFiles(images.length > 0);
  const selection = useSelection();
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const coordinator = workspace?.coordinator;
  const name = workspace?.profile.name ?? "Athena";
  const send = async () => {
    const message = text.trim();
    if (message === "" || sending || coordinator === undefined) return;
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
    setText("");
    setImages([]);
    dropSelection();
    onOpen(coordinator);
  };
  return (
    <div className="w-full max-w-2xl">
      <div className="rounded-2xl bg-background/80 p-2 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
        <textarea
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
          className="block max-h-[40svh] min-h-14 w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none field-sizing-content placeholder:text-muted-foreground"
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
            {images.map((image, index) => (
              <button
                type="button"
                key={image.url}
                aria-label="Remove this image"
                onClick={() =>
                  setImages(images.filter((_, at) => at !== index))
                }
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
            onChange={async (event) => {
              const files = [...(event.target.files ?? [])].slice(
                0,
                8 - images.length,
              );
              event.target.value = "";
              const read = await Promise.all(files.map(readImage)).catch(
                () => [],
              );
              setImages((current) => [...current, ...read]);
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
            onText={(said) =>
              setText((now) =>
                now === "" || /\s$/.test(now) ? now + said : `${now} ${said}`,
              )
            }
            onProblem={setProblem}
          />
          <Button
            size="icon-sm"
            className="rounded-full"
            aria-label="Send"
            disabled={
              text.trim() === "" || sending || coordinator === undefined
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
