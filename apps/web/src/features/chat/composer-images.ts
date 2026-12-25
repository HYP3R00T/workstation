// The images and other files a message can carry.
import type { FileAttachment, ImageAttachment } from "@workstation/protocol";

export const IMAGE_TYPES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
]);

/** Pictures, and other files, that go with one message: this many of each. */
export const MAX_ATTACHED = 8;

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** All of a message's files together, before they are encoded for sending. */
export const MAX_FILE_BYTES = 40 * 1024 * 1024;

type Read = ImageAttachment & { url: string };
type ReadFile = FileAttachment & { size: number };

/** One in a message box, by the id it is kept under. */
export type Attached = Read & { id: string };
export type AttachedFile = ReadFile & { id: string };

/** The file as a data URL, and the base64 part of it. */
function readData(file: File): Promise<{ url: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({ url, data: url.slice(url.indexOf(",") + 1) });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const readImage = async (file: File): Promise<Read> => ({
  mimeType: file.type as ImageAttachment["mimeType"],
  ...(await readData(file)),
});

export const readFile = async (file: File): Promise<ReadFile> => ({
  name: file.name,
  size: file.size,
  data: (await readData(file)).data,
});
