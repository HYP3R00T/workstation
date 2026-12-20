// Appearance's Home section: the scene behind Home's question (a pixel-art place that follows the time of day, your
// own picture, or none), and the greeting with your name. The cards below the fold stay in Home's own Customize.
import {
  Button,
  IconButton,
  Input,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { ImageIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { setHome, useHome } from "@/features/home/home.ts";
import {
  clearOwnPicture,
  OWN_PICTURE,
  pictureProblem,
  setOwnPicture,
  useOwnPicture,
} from "@/features/home/own-picture.ts";
import { slotOf } from "@/features/home/pixel-scene.ts";
import type { SceneId } from "@/features/home/Scene.tsx";
import { ScenePicker } from "@/features/home/ScenePicker.tsx";

const SLOT_NAMES = {
  dawn: "dawn",
  morning: "morning",
  midday: "midday",
  afternoon: "afternoon",
  golden: "golden hour",
  dusk: "dusk",
  evening: "evening",
  night: "night",
} as const;

export function HomeLook() {
  const home = useHome();
  const own = useOwnPicture();
  const slot = slotOf(new Date());
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string>();
  const [name, setName] = useState(home.name);
  useEffect(() => setName(home.name), [home.name]);
  const choose = (scene: SceneId) => setHome({ ...home, scene });
  const upload = async (files: FileList | null) => {
    const picked = files?.[0];
    if (file.current) file.current.value = "";
    if (picked === undefined) return;
    const wrong = pictureProblem(picked);
    setProblem(wrong);
    if (wrong !== undefined) return;
    await setOwnPicture(picked);
    choose("own");
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">Scene</h4>
        <p className="text-xs text-muted-foreground">
          The places change through eight looks from dawn to night with your
          clock. It's {SLOT_NAMES[slot]} now.
        </p>
        <ScenePicker min={130} onUpload={() => file.current?.click()} />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => file.current?.click()}
          >
            <ImageIcon />
            {own === undefined ? "Upload a picture" : "Replace your picture"}
          </Button>
          {own === undefined ? null : (
            <IconButton
              danger
              label="Remove your picture"
              onClick={() => {
                void clearOwnPicture();
                if (home.scene === "own") choose("city");
              }}
            >
              <Trash2Icon />
            </IconButton>
          )}
          <span className="text-xs text-muted-foreground">
            {OWN_PICTURE.width}×{OWN_PICTURE.height} (16:9) shows best. PNG, JPG
            or WebP, up to 5 MB. Keep the subject in the top half: Home's cards
            cover the bottom. It stays in this browser.
          </span>
          <input
            ref={file}
            type="file"
            accept={OWN_PICTURE.types.join(",")}
            className="hidden"
            onChange={(event) => void upload(event.target.files)}
          />
        </div>
        {problem === undefined ? null : (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-medium">Greeting</h4>
          <ToggleGroup
            variant="segmented"
            aria-label="Greeting"
            value={[home.greeting]}
            onValueChange={(next) => {
              const greeting = next[0];
              if (greeting !== undefined) setHome({ ...home, greeting });
            }}
          >
            {[
              { value: "question", label: "Question" },
              { value: "athena", label: "Assistant" },
              { value: "none", label: "None" },
            ].map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="home-name" className="text-sm font-medium">
            Your name
          </label>
          <Input
            id="home-name"
            value={name}
            placeholder="Left out of the greeting when empty"
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setHome({ ...home, name })}
          />
        </div>
      </div>
    </div>
  );
}
