// Appearance's Home section: the picture behind Home (a pixel-art place that follows the time of day, your own picture,
// or none). The preview beside the page shows it on its Home.
import { Button, ErrorLine, IconButton, InfoTip } from "@workstation/ui";
import { ImageIcon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import { setScene, useHome } from "@/features/pages/home/home.ts";
import {
  clearOwnPicture,
  OWN_PICTURE,
  pictureProblem,
  setOwnPicture,
  useOwnPicture,
} from "@/features/pages/home/own-picture.ts";
import { slotOf } from "@/features/pages/home/pixel-scene.ts";
import { ScenePicker } from "@/features/pages/home/ScenePicker.tsx";
import { here } from "@/lib/window-words.ts";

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
  const upload = async (files: FileList | null) => {
    const picked = files?.[0];
    if (file.current) file.current.value = "";
    if (picked === undefined) return;
    const wrong = pictureProblem(picked);
    setProblem(wrong);
    if (wrong !== undefined) return;
    await setOwnPicture(picked);
    setScene("own");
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
                if (home.scene === "own") setScene("sand");
              }}
            >
              <Trash2Icon />
            </IconButton>
          )}
          <InfoTip label="About your own picture">
            {OWN_PICTURE.width}×{OWN_PICTURE.height} (16:9) shows best. PNG, JPG
            or WebP, up to 5 MB. Keep the subject in the top half. It stays in
            {here}.
          </InfoTip>
          <input
            ref={file}
            type="file"
            accept={OWN_PICTURE.types.join(",")}
            className="hidden"
            onChange={(event) => void upload(event.target.files)}
          />
        </div>
        <ErrorLine>{problem}</ErrorLine>
      </div>
    </div>
  );
}
