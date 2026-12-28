// What Claude Code brings to conversations: its MCP servers and plugins, for this computer and for one project. Adding
// one runs a command the owner pasted, so every change here is only for a sign-in that may give the owner's yes
// (owner-only.ts): no agent, studio or script has a way to it.
import {
  AddConnection,
  CheckConnection,
  type CheckedConnection,
  SignInConnection,
  SwitchConnection,
} from "@workstation/protocol";
import { pluginKey } from "../../base/shared/plugins.ts";
import { placeFor } from "../../conversation/claude-code/claude-place.ts";
import { changed } from "../../conversation/runs/recording.ts";
import type { AddCommand } from "../../models/claude-code/connections/add-command.ts";
import { pluginList } from "../../models/claude-code/own-things/plugin-list.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import type { Api } from "../router.ts";

/** Without its settings, which can hold keys. */
const shown = ({ config: _, keys: _keys, ...rest }: AddCommand) =>
  rest satisfies CheckedConnection;

export function connectionsRoutes({ on, options, projectOf }: Api): void {
  const { connections, conversation } = options;
  const { switches, env } = conversation;
  const placeOf = (id: string | undefined) => {
    const project = id === undefined ? undefined : projectOf(id);
    return placeFor(project, {
      defaults: conversation.store.state.tools,
      project: project?.tools,
    });
  };
  const nameOf = (id: string | undefined) =>
    id === undefined ? "this computer" : `the project ${projectOf(id).name}`;
  const switchOf = async (
    key: string,
    value: boolean | null,
    project: string | undefined,
  ) => {
    const change = { [key]: value };
    if (project === undefined)
      await switches.setDefaultSwitches("tools", change);
    else await switches.setProjectSwitches(project, "tools", change);
  };

  on("GET", "/api/connections", (c) =>
    connections.list(
      placeOf(c.query("project")),
      c.query("again") !== undefined,
    ),
  );
  on("GET", "/api/plugins", async (c) => {
    const program = env.claude?.code.program;
    return program === undefined
      ? { plugins: [], hooks: [] }
      : pluginList(program, placeOf(c.query("project")));
  });
  on("POST", "/api/connections/check", async (c) => {
    const { command, project } = await c.body(CheckConnection);
    return shown(connections.check(command, placeOf(project)));
  });
  on("POST", "/api/connections", async (c) => {
    const { command, project, secret } = await c.body(AddConnection);
    const { plugin, ...added } = await connections.add(
      command,
      placeOf(project),
      secret,
    );
    // Claude Code has plugins for every folder: one for a project is switched off elsewhere.
    if (plugin !== undefined && project !== undefined) {
      await switchOf(pluginKey(plugin), false, undefined);
      await switchOf(pluginKey(plugin), true, project);
    }
    changed(
      env.record,
      `connections of ${nameOf(project)}`,
      `added the ${added.kind} ${added.name}`,
      signedInAs(c.session),
    );
    return shown(added);
  });
  on("DELETE", "/api/connections", async (c) => {
    const name = c.query("name") ?? "";
    const project = c.query("project");
    await connections.remove(name, placeOf(project));
    changed(
      env.record,
      `connections of ${nameOf(project)}`,
      `removed ${name}`,
      signedInAs(c.session),
    );
  });
  on("POST", "/api/connections/sign-in", async (c) => {
    const { name, project } = await c.body(SignInConnection);
    return connections.signIn(name, placeOf(project));
  });
  on("PUT", "/api/connections/switch", async (c) => {
    const { key, on: value, project } = await c.body(SwitchConnection);
    await switchOf(key, value, project);
  });
}
