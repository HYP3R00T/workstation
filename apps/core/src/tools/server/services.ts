// Services with an official MCP server, ready to connect: each becomes an ordinary file in `mcp/`, with the scopes for
// only reading unless the owner wants more. Addresses, scopes and how one gets an app were read from each service's own
// pages on 2026-12-23. A server says every scope it has when asked, which is why they are named here.
import type { ServiceInfo } from "@workstation/protocol";

type Rights = { url?: string; scope?: string };

type Service = Omit<ServiceInfo, "connected" | "clientId"> & {
  url: string;
  read: Rights;
  write: Rights;
  /** The address its app is registered with, where a free port is not allowed. */
  callbackUrl?: string;
};

const google = (names: string[]): string =>
  names.map((name) => `https://www.googleapis.com/auth/${name}`).join(" ");

const GOOGLE_APP: ServiceInfo["app"] = {
  id: "google",
  secret: "GOOGLE_CLIENT_SECRET",
  page: "https://developers.google.com/workspace/guides/configure-mcp-servers",
  steps:
    "Free. On that page choose personal use, then a desktop app for an AI-powered agent, and copy its client ID and secret. One app does for Gmail, Calendar and Drive.",
};

const SLACK_READ = [
  "search:read.public",
  "search:read.private",
  "search:read.im",
  "search:read.mpim",
  "channels:history",
  "groups:history",
  "im:history",
  "mpim:history",
  "users:read",
];

export const SERVICES: readonly Service[] = [
  {
    id: "gmail",
    name: "Gmail",
    url: "https://gmailmcp.googleapis.com/mcp/v1",
    app: GOOGLE_APP,
    read: { scope: google(["gmail.readonly"]) },
    write: { scope: google(["gmail.modify"]) },
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    url: "https://calendarmcp.googleapis.com/mcp/v1",
    app: GOOGLE_APP,
    read: {
      scope: google([
        "calendar.calendarlist.readonly",
        "calendar.events.readonly",
        "calendar.events.freebusy",
      ]),
    },
    write: {
      scope: google([
        "calendar.calendarlist.readonly",
        "calendar.events",
        "calendar.events.freebusy",
      ]),
    },
  },
  {
    id: "google-drive",
    name: "Google Drive",
    url: "https://drivemcp.googleapis.com/mcp/v1",
    app: GOOGLE_APP,
    read: { scope: google(["drive.readonly"]) },
    write: { scope: google(["drive.readonly", "drive.file"]) },
  },
  {
    id: "github",
    name: "GitHub",
    url: "https://api.githubcopilot.com/mcp/",
    token: {
      secret: "GITHUB_TOKEN",
      page: "https://github.com/settings/personal-access-tokens",
      steps:
        "Agents can use the gh program instead, when it is signed in. For this, make a fine-grained token with only the repositories and rights you want to give.",
    },
    read: { url: "https://api.githubcopilot.com/mcp/readonly" },
    write: {},
  },
  {
    id: "slack",
    name: "Slack",
    url: "https://mcp.slack.com/mcp",
    callbackUrl: "http://localhost:8765/callback",
    app: {
      id: "slack",
      secret: "SLACK_CLIENT_SECRET",
      page: "https://api.slack.com/apps",
      steps:
        "Make an app in your workspace, which its owners may have to approve. Under Agents switch on the Slack MCP server, add the redirect address http://localhost:8765/callback and the user scopes you want, install it, and copy its client ID and secret.",
    },
    read: { scope: SLACK_READ.join(" ") },
    write: { scope: [...SLACK_READ, "chat:write"].join(" ") },
  },
  {
    id: "notion",
    name: "Notion",
    url: "https://mcp.notion.com/mcp",
    // Notion has one right for all.
    always: true,
    read: {},
    write: {},
  },
  {
    id: "linear",
    name: "Linear",
    url: "https://mcp.linear.app/mcp",
    read: { url: "https://mcp.linear.app/mcp/readonly", scope: "read" },
    write: { scope: "read write" },
  },
  {
    id: "atlassian",
    name: "Jira and Confluence",
    url: "https://mcp.atlassian.com/v2/mcp",
    read: {
      scope:
        "offline_access read:me read:account read:jira:agent-interface search:jira:agent-interface read:confluence:agent-interface search:confluence:agent-interface",
    },
    write: {
      scope:
        "offline_access read:me read:account read:jira:agent-interface search:jira:agent-interface write:jira:agent-interface read:confluence:agent-interface search:confluence:agent-interface write:confluence:agent-interface",
    },
  },
];

/** What its file in `mcp/` holds. */
export function serviceFile(
  { name, url, app, token, callbackUrl, read, write }: Service,
  { changes, clientId }: { changes: boolean; clientId?: string | undefined },
): string {
  const rights = changes ? write : read;
  const oauth = {
    ...(app === undefined
      ? {}
      : { clientId, clientSecret: `\${${app.secret}}` }),
    ...(callbackUrl === undefined ? {} : { callbackUrl }),
    ...(rights.scope === undefined ? {} : { scope: rights.scope }),
  };
  return `${JSON.stringify(
    {
      type: "http",
      url: rights.url ?? url,
      description: `${name}, from its own server.`,
      ...(token === undefined
        ? {}
        : { headers: { Authorization: `Bearer \${${token.secret}}` } }),
      ...(Object.keys(oauth).length === 0 ? {} : { oauth }),
    },
    null,
    2,
  )}\n`;
}

/** For an agent that looks for a server: the service it means, if it is one of these. */
export function readyFor(query: string): string {
  const words = query.toLowerCase();
  const found = SERVICES.filter(
    ({ id, name }) =>
      [id, ...name.toLowerCase().split(" ")].some(
        (word) => word !== "google" && word !== "and" && words.includes(word),
      ) ||
      (id.startsWith("google") && words.includes("google")),
  );
  return found.length === 0
    ? ""
    : `Ready to connect, from the service itself: ${found.map(({ name }) => name).join(", ")}. The person does it in Preferences, MCP servers, with a sign-in and only for reading unless they choose more. Prefer that over the ones below.\n\n`;
}
