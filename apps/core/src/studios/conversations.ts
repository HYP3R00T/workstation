// The conversations a studio opens and writes to: only in its own project, each found again by a key the studio chose.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Project, provenance } from "@workstation/protocol";
import type { StudioContext } from "@workstation/studio-api";
import type { ConversationHost } from "../conversation/host.ts";
import { writePrivateFile } from "../storage/home.ts";

/** The studio's conversations: only in its own project, found again by key in its data folder. */
export function studioConversations(
  host: ConversationHost,
  studio: { id: string; name: string },
  dataFolder: string,
): StudioContext["conversations"] {
  const file = join(dataFolder, "conversations.json");
  const read = async (): Promise<Record<string, number>> => {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Record<string, number>;
    } catch {
      return {};
    }
  };
  const live = (id: number | undefined) => {
    if (id === undefined) return undefined;
    const project = studioProject(host, studio.id);
    const workspace = host.workspace();
    const found = workspace.conversations.find((item) => item.id === id);
    const section = workspace.sections.find(
      (item) => item.id === found?.sectionId,
    );
    return found !== undefined &&
      found.archived !== true &&
      section?.projectId === project?.id
      ? found
      : undefined;
  };
  const from = () =>
    provenance(
      { kind: "studio", id: studio.id, name: studio.name },
      "studio_event",
    );
  const open = async (key: string, title?: string) => {
    const keys = await read();
    const existing = live(keys[key]);
    if (existing !== undefined) return { id: existing.id, created: false };
    const project = studioProject(host, studio.id);
    const section = host
      .workspace()
      .sections.find((item) => item.projectId === project?.id);
    if (section === undefined)
      throw new Error("The studio's project has no section.");
    const created = await host.conversations.createConversation(
      { sectionId: section.id, ...(title === undefined ? {} : { title }) },
      from(),
    );
    await writePrivateFile(
      file,
      `${JSON.stringify({ ...keys, [key]: created.id }, null, 2)}\n`,
    );
    return { id: created.id, created: true };
  };
  return {
    open,
    send: async (key, text, options) => {
      const { id } = await open(key, options?.title);
      await host.messages.send(
        id,
        { clientId: randomUUID(), text, mode: "followUp" },
        from(),
      );
      return { id };
    },
    list: async () => {
      const keys = await read();
      return Object.entries(keys).flatMap(([key, id]) => {
        const found = live(id);
        return found === undefined
          ? []
          : [{ key, id, title: found.title, busy: found.busy }];
      });
    },
  };
}

/** The project a studio owns, made when it is first switched on. */
export function studioProject(
  host: ConversationHost,
  id: string,
): Project | undefined {
  return host.workspace().projects.find((project) => project.studio === id);
}
