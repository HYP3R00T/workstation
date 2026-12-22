// The title of an instruction section, edited in place.
import { useDraft } from "@/features/personalization/parts.tsx";

/** An added section's title, saved when the cursor leaves it; an empty one goes back to what it was. */
export function Title({
  saved,
  onSave,
}: {
  saved: string;
  onSave: (title: string) => void;
}) {
  const { draft, setDraft, focus, blur } = useDraft(saved);
  return (
    <input
      aria-label="Section title"
      value={draft}
      maxLength={80}
      onFocus={focus}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        blur();
        const title = draft.trim();
        if (title === "") setDraft(saved);
        else if (title !== saved) onSave(title);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className="w-full min-w-0 bg-transparent text-sm font-medium outline-none"
    />
  );
}
