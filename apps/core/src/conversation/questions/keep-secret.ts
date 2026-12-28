// The answer to a card that asks for a secret: what was typed is kept where the card said, and goes to no conversation.
import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import { studioTools } from "../../agent/builtins/kernel.ts";
import type { SecretStore } from "../../base/secrets/store.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";

/** Puts what was typed into a secret's card where the card said, and gives back an answer without it. */
export async function keepSecret(
  secrets: SecretStore | undefined,
  { secret }: AskQuestion,
  { outcome, value }: AskAnswer,
): Promise<AskAnswer> {
  if (outcome !== "answered") return { outcome };
  if (secret === undefined || typeof value !== "string" || value === "")
    throw new WorkspaceError(400, "Type the secret first.");
  if (secret.studioId !== undefined) {
    const { host } = studioTools;
    if (host === undefined)
      throw new WorkspaceError(
        503,
        "Studios are not running, so nothing was saved. Try again in a moment.",
      );
    await host.set(secret.studioId, { [secret.name]: value });
  } else await secrets?.set(secret.name, value, secret.projectId);
  return { outcome, value: true };
}
