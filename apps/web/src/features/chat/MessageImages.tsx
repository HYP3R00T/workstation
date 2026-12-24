// Pictures in the transcript: the ones sent with a message, and the ones an agent drew.
import { cn } from "@workstation/ui";

export const imageUrl = (conversationId: number, itemId: number, n: number) =>
  `/api/conversations/${conversationId}/messages/${itemId}/images/${n}`;

/** Images beside each other, a message's at the right and an agent's at the left; each opens whole in a new tab. */
export function MessageImages({
  urls,
  alt = "Attachment",
  align = "end",
}: {
  urls: readonly string[];
  alt?: string;
  align?: "start" | "end";
}) {
  return (
    <div
      className={cn(
        "flex max-w-[85%] flex-wrap gap-2",
        align === "end" && "justify-end",
      )}
    >
      {urls.map((url, n) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="overflow-hidden rounded-xl"
        >
          <img
            src={url}
            alt={`${alt} ${n + 1}`}
            loading="lazy"
            className="max-h-48 max-w-64 object-cover"
          />
        </a>
      ))}
    </div>
  );
}
