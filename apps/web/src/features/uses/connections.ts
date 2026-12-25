// What Claude Code brings here, read from Core and changed there: its connections and plugins, for one project or for
// this computer.
import type {
  ClaudePlugin,
  Connection,
  Connections,
  Project,
} from "@workstation/protocol";
import { useEffect, useState } from "react";
import { call, read, request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

/** Whether it is on here: the project's own switch, else the computer's. */
export const isOnHere = ({
  computer,
  project,
}: Pick<Connection | ClaudePlugin, "computer" | "project">): boolean =>
  project ?? computer;

/** What a switch pressed in a project saves: nothing of its own where that is what the computer says anyway. */
export const switchedTo = (
  on: boolean,
  item: Pick<Connection | ClaudePlugin, "computer">,
  inProject: boolean,
): boolean | null => (inProject && on === item.computer ? null : on);

export function useConnections(project: string | undefined, wanted = true) {
  const place = project === undefined ? "" : `project=${project}`;
  /** The one whose sign-in is under way, and its page. */
  const [signing, setSigning] = useState<{ name: string; url?: string }>();
  const [problem, setProblem] = useState<string>();
  const { value, failed, reload } = useFetched<Connections>(
    wanted ? `/api/connections?${place}` : undefined,
    signing?.url === undefined ? 0 : 2000,
  );
  const done =
    value?.connections.find(({ name }) => name === signing?.name)?.state ===
    "ready";
  useEffect(() => {
    if (done) setSigning(undefined);
  }, [done]);
  const again = async () => {
    await read(`/api/connections?${place}&again`);
    reload();
  };
  // The Claude account's own page tells Core nothing, so it asks again when they are back.
  const url = signing?.url;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the page matters
  useEffect(() => {
    if (url === undefined) return;
    const back = () => void again();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [url]);
  const changed = async (change: Promise<string | undefined>) => {
    const said = await change;
    setProblem(said);
    reload();
    return said;
  };
  const where = project === undefined ? {} : { project };
  return {
    value,
    failed,
    problem,
    signing,
    reload,
    again,
    signIn: async (name: string) => {
      setSigning({ name });
      const answer = await request<{ url: string }>(
        "POST",
        "/api/connections/sign-in",
        { name, ...where },
      );
      setProblem(answer.ok ? undefined : answer.problem);
      setSigning(answer.ok ? { name, url: answer.value.url } : undefined);
    },
    remove: (name: string) =>
      changed(
        call(
          "DELETE",
          `/api/connections?name=${encodeURIComponent(name)}&${place}`,
        ),
      ),
    turn: (item: Connection | ClaudePlugin, on: boolean) =>
      changed(
        call("PUT", "/api/connections/switch", {
          key: item.key,
          on: switchedTo(on, item, project !== undefined),
          ...where,
        }),
      ),
  };
}

export type ConnectionsHere = ReturnType<typeof useConnections>;
export type ForProject = Pick<Project, "id" | "name" | "icon" | "color">;
