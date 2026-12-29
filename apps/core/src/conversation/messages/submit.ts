// Gives a message to Durable: in the envelope that says who sent it, with its images fitted and its files named.
import type {
  Provenance,
  SendMessage,
  SendResult,
} from "@workstation/protocol";
import { envelope, referenceNotice } from "../../base/provenance/envelope.ts";
import type { ImageContent, TextContent } from "../../models/engine/ai.ts";
import type { Conversation } from "../../models/engine/durable.ts";
import { fitImage } from "../../models/engine/durable-images-fit.ts";
import {
  type ImageProcessor,
  imageLimits,
} from "../../models/engine/durable-tools.ts";
import { type UserEntryData, userEntry } from "../../models/engine/mapping.ts";
import { context } from "../host/part.ts";

/**
 * Sends a message from `from`. The client ID is Durable's request ID, so a retried send finds the first one. The model
 * gets the text in the envelope `from` names; the transcript keeps the text as written and the provenance beside it.
 * Images are fitted to the model's limits first, with notes for the model on what changed or was left out.
 */
export async function submitMessage(
  conversation: Conversation,
  message: SendMessage,
  from: Provenance,
  images?: ImageProcessor,
  /** What the model gets instead of the text, such as a skill put in by `/skill:name`; the owner still sees the text. */
  modelText?: string,
  /** Notices of Core's own the model gets beside the message. */
  notices: readonly string[] = [],
  /** Where the files it carries are kept. */
  files: readonly string[] = [],
): Promise<SendResult> {
  const data: UserEntryData = {
    text: message.text,
    clientId: message.clientId,
    from,
    ...(files.length === 0 ? {} : { files: [...files] }),
    ...(message.card === undefined ? {} : { card: message.card }),
    ...(message.selection === undefined
      ? {}
      : { selection: message.selection }),
  };
  const notes = files.map((path) => `Attached file: ${path}`);
  const blocks: ImageContent[] = [];
  for (const image of message.images ?? []) {
    const bytes = Buffer.from(image.data, "base64");
    if (images === undefined) {
      blocks.push({
        type: "image",
        data: image.data,
        mimeType: image.mimeType,
      });
      continue;
    }
    const fitted = await fitImage(
      bytes,
      image.mimeType,
      imageLimits(undefined),
      images,
    );
    if (fitted.kind === "fitted") {
      blocks.push(fitted.image);
      notes.push(...fitted.notes);
    } else notes.push(fitted.note);
  }
  const body = [modelText ?? message.text, ...notes.map((note) => `(${note})`)]
    .filter((part) => part !== "")
    .join("\n\n");
  // A quote of the owner's original request travels beside the message as a notice, never inside it.
  const text = [
    envelope(from, body, new Date()),
    referenceNotice(from),
    ...notices,
  ]
    .filter((part) => part !== undefined)
    .join("\n");
  const content: string | (TextContent | ImageContent)[] =
    (message.images?.length ?? 0) > 0
      ? [{ type: "text" as const, text }, ...blocks]
      : text;
  const submission = await conversation.submit(
    {
      type: "input",
      content,
      requestId: message.clientId,
      entry: userEntry(data),
      whenBusy: message.mode === "steer" ? "steer" : "followUp",
    },
    context,
  );
  const record = await submission.status(context);
  return { submissionId: submission.id, status: record.status };
}
