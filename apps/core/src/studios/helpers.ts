// Small helpers of the studio loader.

import { relative, resolve, sep } from "node:path";
import type { StudioResponse } from "@workstation/studio-api";

/** A file in a studio's data folder; a name that climbs out of it is refused. */
export function dataPath(folder: string, name: string): string {
  const path = resolve(folder, name.endsWith(".json") ? name : `${name}.json`);
  const inside = relative(folder, path);
  if (inside === "" || inside.startsWith("..") || inside.includes(`..${sep}`))
    throw new Error(`${name} is outside the studio's data folder.`);
  return path;
}

export function answerOf(response: StudioResponse): {
  status: number;
  body: unknown;
} {
  if (
    response !== null &&
    typeof response === "object" &&
    !Array.isArray(response) &&
    typeof (response as { status?: unknown }).status === "number" &&
    Object.keys(response).every((key) => key === "status" || key === "body")
  ) {
    const { status, body } = response as { status: number; body?: unknown };
    return { status, body: body ?? null };
  }
  return { status: 200, body: response ?? null };
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
