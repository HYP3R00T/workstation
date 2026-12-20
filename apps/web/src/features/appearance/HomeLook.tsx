// Appearance's Home section: the scene behind Home's question (a pixel-art place that follows the time of day, your
// own picture, or none) and the line that greets you, whose name is the nickname from Personalization. The preview
// beside the page shows it on its Home. The cards below the fold stay in Home's own Customize.
import {
  Button,
  IconButton,
  InfoTip,
  Input,
  SettingsGroup,
  SettingsRow,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { ImageIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import {
  type Greeting,
  greetingText,
  OWN_WORDS,
  setHome,
  useHome,
} from "@/features/home/home.ts";
import {
  clearOwnPicture,
  OWN_PICTURE,
  pictureProblem,
  setOwnPicture,
  useOwnPicture,
} from "@/features/home/own-picture.ts";
import { slotOf } from "@/features/home/pixel-scene.ts";
import { dayAndTime, Scene, type SceneId } from "@/features/home/Scene.tsx";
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

const GREETING_OPTIONS: { value: Greeting; label: string }[] = [
  { value: "question", label: "Question" },
  { value: "athena", label: "Assistant" },
  { value: "own", label: "Your own" },
  { value: "none", label: "None" },
];

export function HomeLook({
  nickname,
  onPersonalization,
}: {
  /** The owner's nickname from Personalization; the greeting uses it. */
  nickname: string | undefined;
  /** Opens Personalization, where the nickname is changed. */
  onPersonalization?: (() => void) | undefined;
}) {
  const home = useHome();
  const name = nickname?.trim() ?? "";
  const own = useOwnPicture();
  const slot = slotOf(new Date());
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string>();
  // Kept apart from the store so typing a space at the end is not trimmed away mid-word.
  const [words, setWords] = useState(home.words);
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <h4 className="text-sm font-medium">Scene</h4>
          <InfoTip label="About the scene">
            The places move through eight looks from dawn to night with your
            clock. It's {SLOT_NAMES[slot]} now.
          </InfoTip>
        </div>
        <ScenePicker min={84} onUpload={() => file.current?.click()} />
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
          <InfoTip label="About your own picture">
            {OWN_PICTURE.width}×{OWN_PICTURE.height} (16:9) shows best. PNG, JPG
            or WebP, up to 5 MB. Keep the subject in the top half. It stays in
            this browser.
          </InfoTip>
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
      <SettingsGroup>
        <SettingsRow label="Greeting" wide>
          <ToggleGroup
            variant="segmented"
            aria-label="Greeting"
            value={[home.greeting]}
            onValueChange={(next) => {
              const greeting = next[0];
              if (greeting !== undefined) setHome({ ...home, greeting });
            }}
          >
            {GREETING_OPTIONS.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
        {home.greeting === "own" ? (
          <SettingsRow
            label="Your words"
            htmlFor="home-words"
            info="{name} becomes your nickname. Without one, it is left out."
            indent
            wide
          >
            <Input
              id="home-words"
              value={words}
              placeholder={OWN_WORDS}
              maxLength={80}
              onChange={(event) => {
                setWords(event.target.value);
                setHome({ ...home, words: event.target.value });
              }}
            />
          </SettingsRow>
        ) : null}
        <SettingsRow label="Day and time" htmlFor="home-clock">
          <Switch
            id="home-clock"
            checked={home.clock}
            onCheckedChange={(clock) => setHome({ ...home, clock })}
          />
        </SettingsRow>
        <SettingsRow
          label="Your name"
          info="Your nickname from Personalization, which agents use too."
          hint={name === "" ? "Not set" : name}
        >
          {onPersonalization === undefined ? null : (
            <IconButton
              label="Change in Personalization"
              onClick={onPersonalization}
            >
              <PencilIcon />
            </IconButton>
          )}
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
}
