// The workspace, the coordinator, notes, the Inbox, the work ledger and live tasks.

import {
  DecideProposal,
  MarkInboxRead,
  PromptPreviewRequest,
  SaveNote,
  SavePrompt,
  SetMeaningSearch,
  UpdateCoordinator,
  UpdatePersonalization,
  UpdateWork,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import type { Api } from "../router.ts";

export function workspaceRoutes({ on, options }: Api): void {
  const { conversation, prompts } = options;
  const meaning = () => {
    const found = conversation.search.meaning;
    if (found === undefined) throw new RequestError(404, "Not here.");
    return found;
  };
  on("GET", "/api/workspace", () => conversation.workspace());
  // What was said, for the palette and the thread list: everywhere, in one project, or outside every project (`none`).
  on("GET", "/api/search", async (c) => {
    const project = c.query("project");
    return {
      found: await conversation.search.searchConversations(
        (c.query("q") ?? "").slice(0, 200),
        {
          projectId: project === "none" ? null : (project ?? undefined),
          limit: 12,
          typing: true,
        },
      ),
    };
  });
  // Notes and documents, asked for apart: reading many new ones must not hold up what was said.
  on("GET", "/api/search/pages", async (c) => ({
    found: await conversation.search.findPages(
      (c.query("q") ?? "").slice(0, 200),
      8,
    ),
  }));
  on("GET", "/api/search/page", (c) =>
    conversation.search.page(c.query("path") ?? ""),
  );
  on("GET", "/api/search/meaning", () => meaning().state());
  on("PUT", "/api/search/meaning", async (c) =>
    meaning().set((await c.body(SetMeaningSearch)).on),
  );
  on("PATCH", "/api/personalization", async (c) =>
    conversation.instructions.updatePersonalization(
      await c.body(UpdatePersonalization),
    ),
  );
  on("PATCH", "/api/coordinator", async (c) =>
    conversation.coordinatorFiles.updateCoordinator(
      await c.body(UpdateCoordinator),
    ),
  );
  on("POST", "/api/coordinator/clear", () =>
    conversation.coordinators.clearCoordinator(),
  );
  on("POST", "/api/prompt-preview", async (c) =>
    conversation.prompt.promptPreview(await c.body(PromptPreviewRequest)),
  );
  on("GET", "/api/saved-prompts", () => prompts.list());
  on("PUT", "/api/saved-prompts", async (c) =>
    prompts.save(await c.body(SavePrompt)),
  );
  on("DELETE", "/api/saved-prompts/:id", (_, id) => prompts.remove(id));
  on("POST", "/api/notes", async (c) => {
    const { scope, text } = await c.body(SaveNote);
    return conversation.notes.remember(scope, text, "you");
  });
  on("PATCH", "/api/notes/:id", async (c, id) =>
    conversation.notes.editNote(
      id,
      (await c.body(SaveNote.pick({ text: true }))).text,
    ),
  );
  on("DELETE", "/api/notes/:id", (_, id) => conversation.notes.forget(id));
  on("POST", "/api/inbox/read", async (c) => {
    await conversation.inbox.markInboxRead(await c.body(MarkInboxRead));
  });
  on("POST", "/api/proposals/:id", async (c, id) =>
    conversation.proposals.decide(id, (await c.body(DecideProposal)).decision),
  );
  on("GET", "/api/learning", () => conversation.workReview.learning());
  on("PATCH", "/api/work/:id", async (c, id) =>
    conversation.work.updateWork(id, await c.body(UpdateWork)),
  );
  on("DELETE", "/api/reports", () => conversation.clearReports());
  on("POST", "/api/tasks/:n/stop", async (_, id) => {
    await conversation.runs.stopTask(id);
  });
  on("POST", "/api/stop-everything", async () => {
    await options.studios?.stopJobs();
    return conversation.stopAll.stopEverything();
  });
}
