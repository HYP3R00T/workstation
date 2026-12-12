// Preferences › Personas: who an agent speaks as. A persona is a file with a name, a face, a tone and its own words;
// agents name one with `persona:`, and one can be applied to the global coordinator. Only Workstation's own files can
// be edited. The design note is docs/discovery/agents-personas-and-project-coordinator.md.
import type {
  CoordinatorTone,
  PersonaCatalog,
  PersonaDef,
} from "@workstation/protocol";
import {
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { call } from "@/lib/api.ts";

const TONES = ["concise", "friendly", "formal"] as const;

/** A persona's file as text, rebuilt from its fields. */
export function personaFile(persona: PersonaDef): string {
  return [
    "---",
    `name: ${persona.name}`,
    `description: ${persona.description}`,
    ...(persona.avatar === undefined ? [] : [`avatar: ${persona.avatar}`]),
    ...(persona.tone === undefined ? [] : [`tone: ${persona.tone}`]),
    "---",
    "",
    persona.instructions,
    "",
  ].join("\n");
}

const TEMPLATE = `---
name: new-persona
description: Who it is in one line.
avatar: Juno
tone: concise
---

How it thinks and talks.
`;

export function PersonasPage() {
  const [catalog, setCatalog] = useState<PersonaCatalog>();
  const [error, setError] = useState<string>();
  const [reads, setReads] = useState(0);
  const [draft, setDraft] = useState<{ name: string; text: string }>();
  const [applied, setApplied] = useState<string>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: reads is the reason to read again
  useEffect(() => {
    let current = true;
    void fetch("/api/personas")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: PersonaCatalog | undefined) => {
        if (current && body !== undefined) setCatalog(body);
      })
      .catch(() => setError("Core did not answer."));
    return () => {
      current = false;
    };
  }, [reads]);
  const reload = useCallback(() => setReads((count) => count + 1), []);
  const run = async (method: string, path: string, body?: unknown) => {
    setError(undefined);
    const failed = await call(method, path, body);
    if (failed !== undefined) setError(failed);
    reload();
    return failed === undefined;
  };
  const applyToCoordinator = async (persona: PersonaDef) => {
    const failed = await workspaceApi.updateCoordinator({
      name: persona.name,
      ...(persona.avatar === undefined ? {} : { avatar: persona.avatar }),
      tone: (TONES.some((tone) => tone === persona.tone)
        ? persona.tone
        : "default") as CoordinatorTone,
      instructions: persona.instructions,
    });
    if (failed === undefined) setApplied(persona.name);
    else setError(failed);
  };
  const personas = catalog?.personas ?? [];
  return (
    <div className="flex flex-col gap-6 py-2">
      {error === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {draft === undefined ? null : (
        <section aria-label="Edit persona" className="flex flex-col gap-2">
          <div className="flex h-8 items-center gap-2">
            <h2 className="flex-1 text-sm font-semibold">{draft.name}</h2>
            <ControlButton label="Discard" onClick={() => setDraft(undefined)}>
              <Undo2Icon />
            </ControlButton>
            <Button
              size="sm"
              onClick={() =>
                void run("PUT", "/api/personas", draft).then((ok) => {
                  if (ok) setDraft(undefined);
                })
              }
            >
              Save
            </Button>
          </div>
          <textarea
            aria-label="Persona file"
            className="min-h-48 w-full rounded-md bg-muted/40 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            spellCheck={false}
            value={draft.text}
            onChange={(event) =>
              setDraft({ ...draft, text: event.target.value })
            }
          />
        </section>
      )}
      <section aria-label="Personas" className="flex flex-col gap-1">
        <div className="flex h-8 items-center gap-2">
          <h2 className="text-sm font-semibold">Personas</h2>
          <span className="flex-1 text-xs text-muted-foreground tabular-nums">
            {personas.filter((persona) => persona.status === "ok").length}
          </span>
          <ControlButton
            label="New persona"
            onClick={() => setDraft({ name: "new-persona", text: TEMPLATE })}
          >
            <PlusIcon />
          </ControlButton>
        </div>
        {catalog !== undefined && personas.length === 0 ? (
          <p className="text-xs text-muted-foreground">No personas yet.</p>
        ) : null}
        {personas.map((persona) => (
          <div
            key={persona.path}
            className="flex min-h-10 items-center gap-2 rounded-md px-2 py-1 hover:bg-muted/40"
          >
            <Avatar
              avatar={persona.avatar ?? persona.name}
              color="default"
              className="size-6 shrink-0"
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-2 text-sm">
                <span className="truncate">{persona.name}</span>
                {persona.tone === undefined ? null : (
                  <Badge variant="secondary">{persona.tone}</Badge>
                )}
                {persona.status === "ok" ? null : (
                  <Badge
                    variant={
                      persona.status === "problem" ? "destructive" : "outline"
                    }
                    title={
                      persona.problem ?? `Shadowed by ${persona.shadowedBy}`
                    }
                  >
                    {persona.status === "problem" ? "Problem" : "Shadowed"}
                  </Badge>
                )}
                {applied === persona.name ? (
                  <Badge variant="outline">Coordinator</Badge>
                ) : null}
              </span>
              <span
                className="truncate text-xs text-muted-foreground"
                title={persona.description}
              >
                {persona.description}
              </span>
            </div>
            <ControlButton
              label={`Use ${persona.name} for the coordinator`}
              onClick={() => void applyToCoordinator(persona)}
            >
              <SparklesIcon />
            </ControlButton>
            {persona.editable ? (
              <>
                <ControlButton
                  label={`Edit ${persona.name}`}
                  onClick={() =>
                    setDraft({ name: persona.name, text: personaFile(persona) })
                  }
                >
                  <PencilIcon />
                </ControlButton>
                <ControlButton
                  label={`Delete ${persona.name}`}
                  onClick={() =>
                    void run(
                      "DELETE",
                      `/api/personas?name=${encodeURIComponent(persona.name)}`,
                    )
                  }
                >
                  <Trash2Icon />
                </ControlButton>
              </>
            ) : null}
          </div>
        ))}
      </section>
    </div>
  );
}
