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

/** As long as Core waits for one. */
const SIGN_IN_MS = 5 * 60_000;

type Switched = Pick<Connection | ClaudePlugin, "computer" | "project"> &
  Pick<Connection, "replacedBy">;

/** Whether it is on here: the project's own switch, else the computer's, unless the project has its own of the kind. */
export const isOnHere = ({
  computer,
  project,
  replacedBy,
}: Switched): boolean => replacedBy === undefined && (project ?? computer);

/** Whether it belongs in a list of what is connected. One that was never signed in to is only on offer, in the dialog to
 * connect. One that lost its sign-in, or was added and does not start, stays in sight until it is switched off. */
export const isConnected = (
  item: Pick<
    Connection,
    "state" | "wasReady" | "removable" | "computer" | "project" | "replacedBy"
  >,
): boolean =>
  item.state === "ready" ||
  item.state === "starting" ||
  (isOnHere(item) &&
    (item.wasReady || (item.state === "failed" && item.removable)));

/** What a switch pressed in a project saves: nothing of its own where that is what the computer says anyway. One that
 * was replaced there is kept only by a word of the project's. */
export const switchedTo = (
  on: boolean,
  item: Pick<Switched, "computer" | "replacedBy">,
  inProject: boolean,
): boolean | null =>
  inProject && on === item.computer && item.replacedBy === undefined
    ? null
    : on;

/** Whether a plugin brought it, which it is on or off with. */
export const fromPlugin = ({ from }: Pick<Connection, "from">): boolean =>
  from.endsWith(" plugin");

export function useConnections(project: string | undefined, wanted = true) {
  const place = project === undefined ? "" : `project=${project}`;
  /** The one whose sign-in is under way, and its page. */
  const [signing, setSigning] = useState<{ name: string; url?: string }>();
  /** Why a sign-in could not begin, for the row it was asked at. */
  const [refused, setRefused] = useState<{ name: string; why: string }>();
  const [problem, setProblem] = useState<string>();
  /** More can come: the servers of the Claude account answer last. */
  const [looking, setLooking] = useState(false);
  const { value, failed, reload } = useFetched<Connections>(
    wanted ? `/api/connections?${place}` : undefined,
    signing?.url !== undefined ? 2000 : looking ? 700 : 0,
    undefined,
    (now) => setLooking(now.looking),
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
    const over = setTimeout(() => setSigning(undefined), SIGN_IN_MS);
    return () => {
      window.removeEventListener("focus", back);
      clearTimeout(over);
    };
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
    looking,
    problem,
    signing,
    refused,
    reload,
    again,
    signIn: async (name: string) => {
      setSigning({ name });
      setRefused(undefined);
      const answer = await request<{ url: string }>(
        "POST",
        "/api/connections/sign-in",
        { name, ...where },
      );
      if (answer.ok) {
        setSigning({ name, url: answer.value.url });
        // A browser that takes too long over it blocks this, and then the row's button opens the page.
        window.open(answer.value.url, "_blank", "noopener,noreferrer");
      } else {
        setSigning(undefined);
        setRefused({ name, why: answer.problem });
      }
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
