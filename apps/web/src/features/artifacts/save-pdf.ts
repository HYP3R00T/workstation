// Saves a version of an artifact as a PDF, which Core makes. Resolves to a problem to show, or undefined.
import { pdfOf } from "./artifacts.ts";

export async function savePdf(
  id: string,
  n: number,
  title: string,
): Promise<string | undefined> {
  const answer = await fetch(pdfOf(id, n)).catch(() => undefined);
  if (answer === undefined) return "Core did not answer. Is it running?";
  if (!answer.ok) {
    const { error } = (await answer.json().catch(() => ({}))) as {
      error?: string;
    };
    return error ?? "The PDF could not be made.";
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await answer.blob());
  link.download = `${title.replaceAll(/[\\/:*?"<>|]/g, " ").trim()}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return undefined;
}
