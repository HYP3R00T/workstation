// The images that will go with the message, above its text.

import { InputGroupAddon } from "@workstation/ui";
import { XIcon } from "lucide-react";
import type { Attached } from "./composer-images.ts";

export function AttachedImages({
  images,
  onRemove,
}: {
  images: readonly Attached[];
  onRemove: (index: number) => void;
}) {
  if (images.length === 0) return null;
  return (
    <InputGroupAddon align="block-start" className="flex-wrap gap-2 px-3 pt-3">
      {images.map((image, index) => (
        <span key={image.url} className="group relative">
          <img
            src={image.url}
            alt={`Attachment ${index + 1}`}
            className="size-14 rounded-lg object-cover"
          />
          <button
            type="button"
            aria-label={`Remove image ${index + 1}`}
            onClick={() => onRemove(index)}
            className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
    </InputGroupAddon>
  );
}
