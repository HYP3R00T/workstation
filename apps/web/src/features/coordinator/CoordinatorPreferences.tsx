// The coordinator's own Preferences page: who it is (avatar and name, one compact block), how it talks, and the owner's
// instructions for it. Changes save as they are made, like the rest of Preferences; clearing its conversation is the
// destructive icon at the top right. Its colour is not its own: the app's accent colour is global.
import type {
  CoordinatorProfile,
  CoordinatorTone,
  UpdateCoordinator,
} from "@workstation/protocol";
import { EraserIcon } from "lucide-react";
import { useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { GlyphChoice, PickerGroup } from "@/components/pickers.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { AthenaTools } from "./AthenaTools.tsx";
import { AVATAR_SEEDS, Avatar } from "./Avatar.tsx";

const TONES: { value: CoordinatorTone; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "concise", label: "Concise" },
  { value: "friendly", label: "Friendly" },
  { value: "formal", label: "Formal" },
];

export function CoordinatorPreferences({
  profile,
}: {
  profile: CoordinatorProfile | undefined;
}) {
  if (profile === undefined) return null;
  return <ProfileForm key={JSON.stringify(profile)} profile={profile} />;
}

function ProfileForm({ profile }: { profile: CoordinatorProfile }) {
  const [name, setName] = useState(profile.name);
  const [instructions, setInstructions] = useState(profile.instructions ?? "");
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const save = async (patch: UpdateCoordinator) => {
    setProblem(await workspaceApi.updateCoordinator(patch));
  };
  const saveName = () => {
    const next = name.trim();
    if (next === "") setName(profile.name);
    else if (next !== profile.name) void save({ name: next });
  };
  const saveInstructions = () => {
    if (instructions !== (profile.instructions ?? ""))
      void save({ instructions });
  };
  const tone = profile.tone ?? "default";
  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <Avatar
          avatar={profile.avatar}
          color={profile.color}
          className="size-12 shrink-0"
        />
        <div className="grid min-w-0 max-w-sm flex-1 gap-1">
          <Label htmlFor="coordinator-name" className="sr-only">
            Name
          </Label>
          <Input
            id="coordinator-name"
            value={name}
            maxLength={40}
            className="h-9 text-base font-medium"
            onChange={(event) => setName(event.target.value)}
            onBlur={saveName}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </div>
        <div className="flex-1" />
        <ControlButton
          label={`Clear ${profile.name}'s conversation`}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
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
        </ControlButton>
      </div>
      <div className="grid gap-2">
        <Label>Avatar</Label>
        <PickerGroup
          label="Avatar"
          value={profile.avatar}
          onChange={(next) => void save({ avatar: next })}
        >
          {[
            ...(AVATAR_SEEDS.some((seed) => seed === profile.avatar)
              ? []
              : [profile.avatar]),
            ...AVATAR_SEEDS,
          ].map((avatar) => (
            <GlyphChoice
              key={avatar}
              value={avatar}
              name={avatar}
              chosen={avatar === profile.avatar}
              large
            >
              <Avatar
                avatar={avatar}
                color={profile.color}
                className="size-9"
              />
            </GlyphChoice>
          ))}
        </PickerGroup>
      </div>
      <div className="grid gap-2">
        <Label>Tone</Label>
        <ToggleGroup
          aria-label="Tone"
          value={[tone]}
          onValueChange={(value) => {
            const next = value[0] as CoordinatorTone | undefined;
            if (next !== undefined) void save({ tone: next });
          }}
          variant="outline"
          size="sm"
          className="w-fit"
        >
          {TONES.map((item) => (
            <ToggleGroupItem key={item.value} value={item.value}>
              {item.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="coordinator-instructions">Instructions</Label>
        <Textarea
          id="coordinator-instructions"
          value={instructions}
          maxLength={20_000}
          rows={8}
          placeholder="What to focus on, what to avoid"
          onChange={(event) => setInstructions(event.target.value)}
          onBlur={saveInstructions}
        />
      </div>
      {problem !== undefined ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <AthenaTools name={profile.name} />
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}
