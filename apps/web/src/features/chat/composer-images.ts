// The images a message can carry.
import type { ImageAttachment } from "@workstation/protocol";

export const IMAGE_TYPES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
]);

export const MAX_IMAGES = 8;

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export type Attached = ImageAttachment & { url: string };

export function readImage(file: File): Promise<Attached> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({
        mimeType: file.type as ImageAttachment["mimeType"],
        data: url.slice(url.indexOf(",") + 1),
        url,
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
