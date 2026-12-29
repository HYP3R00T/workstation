// Artifacts: pages an agent makes for the person to look at and talk about, such as a mock-up or a few slides, kept
// apart from the project's own files. The design is docs/develop/artifacts.md.
import { z } from "zod";
import { ConversationId } from "../base.ts";

export const ArtifactVersion = z.object({
  n: z.number().int().min(1),
  at: z.number(),
  /** What is new in it, in a few words. */
  note: z.string().optional(),
  /** Core has a picture of it. */
  picture: z.literal(true).optional(),
});

export type ArtifactVersion = z.infer<typeof ArtifactVersion>;

export const Artifact = z.object({
  id: z.string(),
  title: z.string(),
  /** Where it was made or changed last. */
  conversationId: ConversationId,
  /** The file it was read from, which the agent goes on working on. */
  file: z.string(),
  /** Without a change for `ARTIFACT_DAYS` it is deleted, unless it is kept. */
  changedAt: z.number(),
  kept: z.literal(true).optional(),
  /** Oldest first. */
  versions: z.array(ArtifactVersion).min(1),
});

export type Artifact = z.infer<typeof Artifact>;

/** Whether it is a document, written in Markdown, rather than a page. */
export const isDocument = ({ file }: Pick<Artifact, "file">): boolean =>
  /\.md$/i.test(file);

export const ARTIFACT_DAYS = 30;

/** The agents' tool. */
export const ARTIFACT_TOOL = "show_artifact";

/** The first line of what the tool answers says which version it showed, for the chat to draw it. */
export const shownArtifact = (id: string, version: number): string =>
  `Shown: ${id}, version ${version}.`;

export function artifactIn(
  output: string,
): { id: string; version: number } | undefined {
  const [, id, version] =
    /^Shown: ([a-z0-9-]+), version (\d+)\./.exec(output) ?? [];
  return id === undefined ? undefined : { id, version: Number(version) };
}

/** `PUT /api/artifacts/:id`. */
export const KeepArtifact = z.object({ kept: z.boolean() });
