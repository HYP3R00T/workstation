// The message being written in each message box: its text, and which pictures and files go with it. Every conversation
// has one draft, whichever box shows it (the chat, a studio's pill), and so have Home and the new conversation.
import type {
  Attachments,
  FileAttachment,
  ImageAttachment,
} from "@workstation/protocol";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { clearLeftFiles, dropFiles, keepFile } from "./draft-files.ts";
import { draftKeys, draftOf, onDrafts, putDraft } from "./drafts.ts";
import { onPrefill, takePrefill } from "./prefill.ts";

export type KeptImage = { id: string; mimeType: ImageAttachment["mimeType"] };
export type KeptFile = { id: string; name: string; size: number };
export type MessageDraft = {
  text: string;
  images: readonly KeptImage[];
  files: readonly KeptFile[];
};

export const HOME = "home";
export const NEW_CONVERSATION = "new";
export const conversationPlace = (id: number): string => `conversation:${id}`;
/** A box that does not know its conversation yet: what is typed goes along to the one it gets. */
export const NOT_PLACED = "next";

const KEY = "message:";
const EMPTY: MessageDraft = { text: "", images: [], files: [] };

export const messageDraft = (place: string): MessageDraft =>
  draftOf<MessageDraft>(KEY + place) ?? EMPTY;

const idsOf = ({ images, files }: MessageDraft): string[] =>
  [...images, ...files].map(({ id }) => id);

const put = (place: string, next: MessageDraft): void =>
  putDraft(
    KEY + place,
    next.text === "" && idsOf(next).length === 0 ? undefined : next,
  );

/** Changes a draft. A file that is no longer in it is deleted. */
export function changeMessage(
  place: string,
  change: (now: MessageDraft) => Partial<MessageDraft>,
): void {
  const now = messageDraft(place);
  const next = { ...now, ...change(now) };
  put(place, next);
  const left = new Set(idsOf(next));
  dropFiles(idsOf(now).filter((id) => !left.has(id)));
}

/** It was sent, or its conversation is gone. */
export const dropMessage = (place: string): void =>
  changeMessage(place, () => EMPTY);

const joined = (first: string, then: string): string =>
  [first, then].filter((part) => part.trim() !== "").join("\n\n");

/** Hands what was typed before a box had its place to that place. */
export function placeMessage(place: string): void {
  const typed = draftOf<MessageDraft>(KEY + NOT_PLACED);
  if (typed === undefined || place === NOT_PLACED) return;
  const now = messageDraft(place);
  put(place, {
    text: joined(now.text, typed.text),
    images: [...now.images, ...typed.images],
    files: [...now.files, ...typed.files],
  });
  putDraft(KEY + NOT_PLACED, undefined);
}

export async function addToMessage(
  place: string,
  images: readonly ImageAttachment[],
  files: readonly (FileAttachment & { size?: number })[],
): Promise<void> {
  const [pictures, others] = await Promise.all([
    Promise.all(
      images.map(async ({ mimeType, data }) => ({
        id: await keepFile(data),
        mimeType,
      })),
    ),
    Promise.all(
      files.map(async ({ name, data, size }) => ({
        id: await keepFile(data),
        name,
        size: size ?? Math.floor((data.length * 3) / 4),
      })),
    ),
  ]);
  changeMessage(place, (now) => ({
    images: [...now.images, ...pictures],
    files: [...now.files, ...others],
  }));
}

/** A message that did not go out goes back in its box, before what was typed since. */
export function giveBackMessage(
  place: string,
  text: string,
  attachments?: Attachments,
): void {
  changeMessage(place, (now) => ({ text: joined(text, now.text) }));
  if (attachments !== undefined)
    void addToMessage(place, attachments.images ?? [], attachments.files ?? []);
}

/**
 * Puts a text in a box for the person to change and send, before what they typed there: a skill or an agent it names
 * works only at the start. The same text is not put in twice.
 */
export const offerMessage = (place: string, text: string): void =>
  changeMessage(place, (now) =>
    now.text.includes(text.trim()) ? {} : { text: joined(text, now.text) },
  );

export function useMessageDraft(
  place: string,
): [MessageDraft, (next: string | ((now: string) => string)) => void] {
  const draft = useSyncExternalStore(onDrafts, () => messageDraft(place));
  const setText = useCallback(
    (next: string | ((now: string) => string)) =>
      changeMessage(place, ({ text }) => ({
        text: typeof next === "function" ? next(text) : next,
      })),
    [place],
  );
  return [draft, setText];
}

/**
 * Has a box take what is left for it: what was typed before its place was known, and text another page has for the
 * next message, such as Ask agent on a project's GitHub list. `then` runs after the latter.
 */
export function useGivenText(
  place: string | undefined,
  setText: (next: (now: string) => string) => void,
  then?: () => void,
): void {
  const after = useRef(then);
  after.current = then;
  useEffect(() => {
    if (place === undefined) return;
    placeMessage(place);
    const take = () => {
      const given = takePrefill();
      if (given === undefined) return;
      setText((now) => joined(given, now));
      after.current?.();
    };
    take();
    return onPrefill(take);
  }, [place, setText]);
}

/** Where a page of an older version left what was typed as it went. */
const OLD = "workstation.typed";

if (typeof window !== "undefined") {
  for (const store of [sessionStorage, localStorage]) {
    giveBackMessage(NOT_PLACED, store.getItem(OLD) ?? "");
    store.removeItem(OLD);
  }
  void clearLeftFiles(
    () =>
      new Set(
        draftKeys()
          .filter((key) => key.startsWith(KEY))
          .flatMap((key) => idsOf(messageDraft(key.slice(KEY.length)))),
      ),
  );
}
