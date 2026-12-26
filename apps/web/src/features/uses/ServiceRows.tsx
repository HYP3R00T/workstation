// The services with an official MCP server, each a click and a sign-in away: all of them in the dialog to connect, the
// connected ones on a page.
import type { ServiceInfo } from "@workstation/protocol";
import {
  Badge,
  Button,
  ErrorLine,
  Input,
  Label,
  ListRow,
  Switch,
} from "@workstation/ui";
import { CloudIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { call, request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

/** Every project's without a project. */
const useServices = (project: string | undefined) =>
  useFetched<ServiceInfo[]>(
    `/api/services${project === undefined ? "" : `?project=${project}`}`,
  );

export function ServiceRows({
  project,
  connected = false,
  onChanged,
}: {
  /** The project they are for alone, each with a sign-in of its own; every project without one. */
  project?: string | undefined;
  /** Only those that are. */
  connected?: boolean;
  onChanged: () => void;
}) {
  const { value, reload } = useServices(project);
  const shown = value?.filter((service) => service.connected || !connected);
  if (connected && shown?.length === 0)
    return <p className="text-sm text-muted-foreground">None yet.</p>;
  return (
    <div className="flex flex-col">
      {(shown ?? []).map((service) => (
        <ListRow
          key={service.id}
          icon={<CloudIcon />}
          title={service.name}
          label={`${service.name} details`}
          muted={!service.connected}
          status={
            service.connected && !connected ? (
              <Badge variant="secondary">Added</Badge>
            ) : null
          }
        >
          <Service
            service={service}
            project={project}
            onChanged={() => {
              reload();
              onChanged();
            }}
          />
        </ListRow>
      ))}
    </div>
  );
}

function Service({
  service,
  project,
  onChanged,
}: {
  service: ServiceInfo;
  project: string | undefined;
  onChanged: () => void;
}) {
  const id = useId();
  const { app, token } = service;
  const needs = app ?? token;
  const [changes, setChanges] = useState(false);
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [signIn, setSignIn] = useState<string>();
  // They come back from the sign-in page.
  useEffect(() => {
    if (signIn === undefined) return;
    window.addEventListener("focus", onChanged);
    return () => window.removeEventListener("focus", onChanged);
  }, [signIn, onChanged]);
  const connect = async () => {
    setBusy(true);
    const answer = await request<{ signIn?: string }>(
      "POST",
      `/api/services/${service.id}`,
      {
        changes: changes || service.always === true,
        ...(project === undefined ? {} : { project }),
        ...(clientId.trim() === "" ? {} : { clientId }),
        ...(secret.trim() === "" ? {} : { secret }),
      },
    );
    setBusy(false);
    setError(answer.ok ? undefined : answer.problem);
    setSignIn(answer.ok ? answer.value.signIn : undefined);
    if (answer.ok) setSecret("");
    onChanged();
  };
  const remove = async () => {
    setBusy(true);
    setError(
      await call(
        "DELETE",
        `/api/services/${service.id}${project === undefined ? "" : `?project=${project}`}`,
      ),
    );
    setSignIn(undefined);
    setBusy(false);
    onChanged();
  };
  return (
    <div className="flex max-w-lg flex-col gap-3">
      {needs === undefined ? null : (
        <>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {needs.steps}{" "}
            <a
              href={needs.page}
              target="_blank"
              rel="noreferrer noopener"
              className="text-foreground underline"
            >
              Open the page
            </a>
          </p>
          {app === undefined ? null : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-client`}>Client ID</Label>
              <Input
                id={`${id}-client`}
                value={clientId}
                placeholder={service.clientId}
                onChange={(event) => setClientId(event.target.value)}
              />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-secret`}>
              {app === undefined ? "Token" : "Client secret"}
            </Label>
            <Input
              id={`${id}-secret`}
              type="password"
              autoComplete="off"
              value={secret}
              placeholder={
                service.clientId === undefined && !service.connected
                  ? undefined
                  : "Saved"
              }
              onChange={(event) => setSecret(event.target.value)}
            />
          </div>
        </>
      )}
      {service.always === true ? (
        <p className="text-xs">
          It has no read-only sign-in: agents can also change things.
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <Switch
            id={`${id}-changes`}
            size="sm"
            checked={changes}
            onCheckedChange={setChanges}
          />
          <Label htmlFor={`${id}-changes`}>Agents may change things</Label>
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
      <div className="flex gap-2">
        {signIn === undefined ? (
          <Button size="sm" disabled={busy} onClick={() => void connect()}>
            {service.connected ? "Connect again" : "Connect"}
          </Button>
        ) : (
          <Button
            size="sm"
            nativeButton={false}
            render={
              <a href={signIn} target="_blank" rel="noreferrer noopener">
                Sign in
              </a>
            }
          />
        )}
        {service.connected ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void remove()}
          >
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}
