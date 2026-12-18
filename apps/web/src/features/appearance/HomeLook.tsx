// Appearance's Home section: the scene behind Home's question (a pixel-art place that follows the time of day, your
// own picture, or none), and the greeting with your name. The cards below the fold stay in Home's own Customize.
import {
  Button,
  ControlButton,
  cn,
  Input,
  SegmentedControl,
} from "@workstation/ui";
import { ImageIcon, ImageOffIcon, ImageUpIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { setHome, useHome } from "@/features/home/home.ts";
import {
  clearOwnPicture,
  OWN_PICTURE,
  pictureProblem,
  setOwnPicture,
  useOwnPicture,
} from "@/features/home/own-picture.ts";
import { type Place, slotOf } from "@/features/home/pixel-scene.ts";
import { PixelPlace, SCENES, type SceneId } from "@/features/home/Scene.tsx";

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
        <fieldset
          aria-label="Home scene"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6"
        >
          {SCENES.map((scene) => (
            <SceneCard
              key={scene.id}
              title={scene.title}
              chosen={home.scene === scene.id}
              onChoose={() =>
                scene.id === "own" && own === undefined
                  ? file.current?.click()
                  : choose(scene.id)
              }
            >
              {scene.id === "own" ? (
                own === undefined ? (
                  <span className="grid size-full place-items-center text-muted-foreground">
                    <ImageUpIcon className="size-5" />
                  </span>
                ) : (
                  <img src={own} alt="" className="size-full object-cover" />
                )
              ) : scene.id === "none" ? (
                <span className="grid size-full place-items-center bg-card text-muted-foreground">
                  <ImageOffIcon className="size-5" />
                </span>
              ) : (
                <PixelPlace
                  place={scene.id as Place}
                  slot={slot}
                  className="size-full object-cover"
                />
              )}
            </SceneCard>
          ))}
        </fieldset>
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
            <ControlButton
              label="Remove your picture"
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                void clearOwnPicture();
                if (home.scene === "own") choose("city");
              }}
            >
              <Trash2Icon />
            </ControlButton>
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
          <SegmentedControl
            label="Greeting"
            value={home.greeting}
            options={[
              { value: "question", label: "Question" },
              { value: "athena", label: "Assistant" },
              { value: "none", label: "None" },
            ]}
            onChange={(greeting) => setHome({ ...home, greeting })}
          />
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

function SceneCard({
  title,
  chosen,
  onChoose,
  children,
}: {
  title: string;
  chosen: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={cn(
        "flex flex-col gap-1.5 rounded-xl p-1.5 text-left text-xs outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        chosen && "bg-muted ring-2 ring-foreground/70",
      )}
    >
      <span className="block aspect-video overflow-hidden rounded-lg bg-muted">
        {children}
      </span>
      <span className={cn("px-1", chosen && "font-medium")}>{title}</span>
    </button>
  );
}
