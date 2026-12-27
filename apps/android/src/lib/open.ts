import type { Project } from "@workstation/protocol";
import { request } from "./server";

/** The conversation of a project's Lead, which Core makes when it is first opened; or the problem to show. */
export async function leadOf(
  project: Project,
): Promise<{ id: number } | { problem: string }> {
  if (project.coordinator !== undefined) return { id: project.coordinator };
  const made = await request<{ id: number }>(
    "POST",
    `/api/projects/${encodeURIComponent(project.id)}/coordinator`,
    {},
  );
  return made.ok ? { id: made.value.id } : { problem: made.problem };
}
