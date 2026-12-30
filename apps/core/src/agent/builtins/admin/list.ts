// admin_list: the conversations, sections and projects in scope.
import { obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { plural, projectFor, projectOfSection } from "./scope.ts";
import { adminTool } from "./tool.ts";

export const adminList = adminTool({
  name: "admin_list",
  label: "List",
  summary: "List conversations, sections or projects.",
  description:
    "List conversations, sections or projects in your scope. With kind projects, name one project to read the coordinator's current state and last status note.",
  parameters: obj({
    kind: oneOf(["conversations", "sections", "projects"]),
    project: opt(
      str({
        description: "With kind projects, the project ID or name to inspect.",
      }),
    ),
  }),
  replay: "safe",
  act: (args, w) => {
    const { workspace, scope } = w;
    const mine = (projectId: string | undefined) =>
      scope.kind === "global" || projectId === scope.projectId;
    if (args.kind === "projects" && args.project !== undefined) {
      const project = projectFor(w, args.project);
      const coordinator = workspace.conversations.find(
        (item) => item.id === project.coordinator,
      );
      const state =
        coordinator === undefined
          ? "No coordinator yet: the first handoff starts one."
          : `Coordinator [conversation:${coordinator.id}] is ${coordinator.waiting ? "waiting for the owner" : coordinator.busy ? "working" : "idle"}.`;
      const active = workspace.conversations.filter(
        (item) =>
          coordinator !== undefined &&
          item.workerOf === coordinator.id &&
          item.busy,
      ).length;
      return [
        project.name,
        `Folders: ${project.folders.join(", ") || "none"}`,
        state,
        `${plural(active, "active worker")}.`,
        project.status === undefined
          ? "No project status note yet."
          : `Last project status (${new Date(project.status.at).toISOString()}):\n${project.status.text}`,
      ].join("\n");
    }
    if (args.kind === "projects")
      return (
        workspace.projects
          .filter((item) => mine(item.id))
          .map(
            (item) =>
              `${item.id}  ${item.name}  icon: ${item.icon} (${item.color})  folders: ${item.folders.join(", ")}`,
          )
          .join("\n") || "No projects."
      );
    if (args.kind === "sections")
      return (
        workspace.sections
          .filter((item) => mine(item.projectId))
          .map(
            (item) => `${item.id}  ${item.name}  (project ${item.projectId})`,
          )
          .join("\n") || "No sections."
      );
    return (
      workspace.conversations
        .filter(
          (item) =>
            item.coordinatorOf === undefined &&
            item.id !== workspace.coordinator &&
            item.id !== w.caller &&
            mine(projectOfSection(w, item.sectionId)),
        )
        .map((item) => {
          const section = workspace.sections.find(
            (s) => s.id === item.sectionId,
          );
          const project = workspace.projects.find(
            (p) => p.id === section?.projectId,
          );
          return `${item.id}  ${item.title}  (${project === undefined ? "no project" : `project ${project.name}, section ${section?.name}`})`;
        })
        .join("\n") || "No conversations."
    );
  },
});
