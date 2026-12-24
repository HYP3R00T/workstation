// Trying a change to Workstation beside the one that runs: docs/designs/parts.md, "Previews".
import { z } from "zod";

export const Preview = z.object({
  id: z.string(),
  /** `page`: a changed page on the owner's own conversations. `core`: a second Workstation on a copy of the data. */
  kind: z.enum(["page", "core"]),
  /** The folder it is made from, and the branch checked out there. */
  folder: z.string(),
  branch: z.string().optional(),
  /** For a `core`: whether it has the owner's sign-ins, which only the owner can start. */
  signedIn: z.boolean().optional(),
  state: z.enum(["making", "ready", "failed"]),
  problem: z.string().optional(),
  startedAt: z.number(),
});
export type Preview = z.infer<typeof Preview>;

/** What the owner is told before a second Workstation of theirs starts. */
export const COPY_GETS =
  "It gets your model sign-ins and spends from your plans. Agents wrote its code, so it could read those sign-ins. Your other sign-ins, secrets and service keys stay out.";

/** `GET /api/previews`, and the folders a new one can be made from. */
export const PreviewList = z.object({
  previews: z.array(Preview),
  folders: z.array(z.string()),
});
export type PreviewList = z.infer<typeof PreviewList>;

/** `POST /api/previews`: makes one, or makes it again from the folder as it is now. */
export const StartPreview = z.object({
  folder: z.string().min(1),
  kind: Preview.shape.kind.default("page"),
});
export type StartPreview = z.infer<typeof StartPreview>;

/** `POST /api/previews/:id/open`: a link that opens it once, without a sign-in by hand. */
export const PreviewLink = z.object({ url: z.string() });
export type PreviewLink = z.infer<typeof PreviewLink>;
