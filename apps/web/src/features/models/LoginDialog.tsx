// Signing in to a provider: its questions, links and codes, as Core passes them on.

import type { LoginState, ProviderInfo } from "@workstation/protocol";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Hint,
  Input,
} from "@workstation/ui";
import { ExternalLinkIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { type Run, STATUS_TEXT } from "./model-lists.ts";

/** The sign-in in progress, or how the last one ended, as a dialog over the page until it is dismissed. */
export function LoginDialog({
  login,
  provider,
  run,
}: {
  login: LoginState | undefined;
  provider: ProviderInfo | undefined;
  run: Run;
}) {
  const running = login?.status === "running";
  const close = () => {
    if (login === undefined) return;
    // Cancelling also clears it: there is nothing left to read about a sign-in the owner stopped.
    void (async () => {
      if (running && !(await run("POST", `/api/logins/${login.id}/cancel`))) {
        return;
      }
      await run("DELETE", `/api/logins/${login.id}`);
    })();
  };
  return (
    <Dialog
      open={login !== undefined}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {login !== undefined ? (
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {STATUS_TEXT[login.status]}: {provider?.name ?? login.provider}
            </DialogTitle>
            <DialogDescription>
              {login.status === "done"
                ? provider !== undefined &&
                  provider.imageModels + provider.decisionModels >=
                    provider.models
                  ? "Agents can use its models from their next message."
                  : "Add its models to the model picker from the list beside it."
                : login.status === "running"
                  ? "Core runs the sign-in and keeps the credential; it is never shown back here."
                  : "Nothing was saved."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm">
            {running && login.authUrl !== undefined ? (
              <div className="flex flex-col gap-1.5">
                <Button
                  className="w-fit"
                  nativeButton={false}
                  render={
                    <a
                      href={login.authUrl.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    />
                  }
                >
                  Open the sign-in page
                  <ExternalLinkIcon />
                </Button>
                {login.authUrl.instructions !== undefined ? (
                  <p className="text-xs text-muted-foreground">
                    {login.authUrl.instructions}
                  </p>
                ) : null}
              </div>
            ) : null}
            {running && login.deviceCode !== undefined ? (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs">
                  Open{" "}
                  <a
                    href={login.deviceCode.verificationUri}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-primary underline underline-offset-2"
                  >
                    {login.deviceCode.verificationUri}
                  </a>{" "}
                  and enter this code:
                </p>
                <p className="w-fit rounded-md bg-muted px-3 py-1.5 font-mono text-base tracking-widest select-all">
                  {login.deviceCode.userCode}
                </p>
              </div>
            ) : null}
            {login.message !== undefined && running ? (
              <p className="text-xs text-muted-foreground">{login.message}</p>
            ) : null}
            {login.links?.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noreferrer noopener"
                className="w-fit text-xs text-primary underline underline-offset-2"
              >
                {link.label ?? link.url}
              </a>
            ))}
            {running && login.prompt !== undefined ? (
              <PromptForm key={login.prompt.id} login={login} run={run} />
            ) : null}
            {login.status === "failed" && login.error !== undefined ? (
              <ErrorLine>{login.error}</ErrorLine>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant={running ? "outline" : "default"} onClick={close}>
              {running ? "Cancel sign-in" : "Done"}
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function PromptForm({ login, run }: { login: LoginState; run: Run }) {
  const prompt = login.prompt;
  const [value, setValue] = useState("");
  if (prompt === undefined) return null;
  const answer = (text: string) =>
    run("POST", `/api/logins/${login.id}/answer`, {
      promptId: prompt.id,
      value: text,
    });
  if (prompt.kind === "select") {
    return (
      <div className="flex flex-col gap-1 text-xs">
        <p>{prompt.message}</p>
        <div className="flex flex-wrap gap-2">
          {prompt.options?.map((option) => (
            <Hint
              key={option.id}
              label={option.description}
              render={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void answer(option.id)}
                />
              }
            >
              {option.label}
            </Hint>
          ))}
        </div>
      </div>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim() === "") return;
    void answer(value).then((ok) => {
      if (ok) setValue("");
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1 text-xs">
      <label htmlFor={`prompt-${prompt.id}`}>{prompt.message}</label>
      <div className="flex gap-2">
        <Input
          id={`prompt-${prompt.id}`}
          type={prompt.kind === "secret" ? "password" : "text"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={prompt.placeholder}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          className="min-w-0 flex-1 font-mono"
        />
        <Button type="submit">Send</Button>
      </div>
    </form>
  );
}
