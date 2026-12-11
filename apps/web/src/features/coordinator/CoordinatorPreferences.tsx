// The coordinator's own Preferences page: its name (it answers to it, and the app shows it everywhere), its avatar and
// colour, the owner's instructions for it, and clearing its conversation.
import type { CoordinatorProfile, ProjectColor } from "@workstation/protocol";
import { EraserIcon, Undo2Icon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { ColorSwatch } from "@/features/conversations/ProjectDialog.tsx";
import { COLORS } from "@/features/conversations/ProjectIcon.tsx";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { AVATAR_SEEDS, Avatar } from "./Avatar.tsx";

export function CoordinatorPreferences({
  profile,
}: {
  profile: CoordinatorProfile | undefined;
}) {
  if (profile === undefined) return null;
  return <ProfileForm key={JSON.stringify(profile)} profile={profile} />;
}

function ProfileForm({ profile }: { profile: CoordinatorProfile }) {
  const [draft, setDraft] = useState({
    ...profile,
    instructions: profile.instructions ?? "",
  });
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const changed =
    draft.name !== profile.name ||
    draft.avatar !== profile.avatar ||
    draft.color !== profile.color ||
    draft.instructions !== (profile.instructions ?? "");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const failed = await workspaceApi.updateCoordinator(draft);
    setBusy(false);
    setProblem(failed);
  };
  return (
    <form onSubmit={submit} className="grid gap-6">
      <div className="flex items-center gap-4">
        <Avatar avatar={draft.avatar} color={draft.color} className="size-14" />
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="coordinator-name">Name</Label>
          <Input
            id="coordinator-name"
            value={draft.name}
            required
            maxLength={40}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </div>
      </div>
      <div className="grid gap-2">
        <Label>Avatar</Label>
        <ToggleGroup
          aria-label="Avatar"
          value={[draft.avatar]}
          onValueChange={(value) => {
            const next = value[0] as CoordinatorProfile["avatar"] | undefined;
            if (next !== undefined) setDraft({ ...draft, avatar: next });
          }}
          className="flex flex-wrap gap-2"
        >
          {[
            ...(AVATAR_SEEDS.some((seed) => seed === profile.avatar)
              ? []
              : [profile.avatar]),
            ...AVATAR_SEEDS,
          ].map((avatar) => (
            <ToggleGroupItem
              key={avatar}
              value={avatar}
              aria-label={avatar}
              className="size-14 rounded-xl p-0 data-pressed:bg-transparent data-pressed:ring-2 data-pressed:ring-ring"
            >
              <Avatar avatar={avatar} color={draft.color} className="size-12" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label="Colour"
          value={[draft.color]}
          onValueChange={(value) => {
            const next = value[0] as ProjectColor | undefined;
            if (next !== undefined) setDraft({ ...draft, color: next });
          }}
          className="flex flex-wrap gap-1 pt-1"
        >
          {COLORS.map((color) => (
            <ColorSwatch key={color} color={color} />
          ))}
        </ToggleGroup>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="coordinator-instructions">Instructions</Label>
        <Textarea
          id="coordinator-instructions"
          value={draft.instructions}
          maxLength={20_000}
          rows={6}
          placeholder="How it should talk, what to focus on"
          onChange={(event) =>
            setDraft({ ...draft, instructions: event.target.value })
          }
        />
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={!changed || busy}>
          Save
        </Button>
        {changed ? (
          <ControlButton
            label="Undo changes"
            type="button"
            onClick={() =>
              setDraft({ ...profile, instructions: profile.instructions ?? "" })
            }
          >
            <Undo2Icon />
          </ControlButton>
        ) : null}
        {problem !== undefined ? (
          <span role="alert" className="text-sm text-destructive">
            {problem}
          </span>
        ) : null}
        <div className="flex-1" />
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setConfirm({
              title: `Clear ${profile.name}'s conversation?`,
              description: "It starts over with no messages.",
              confirm: "Clear",
              run: workspaceApi.clearCoordinator,
            })
          }
        >
          <EraserIcon />
          Clear conversation
        </Button>
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </form>
  );
}
