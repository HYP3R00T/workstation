// The scenes to pick from, each drawn as it looks now: Appearance's Home section shows them. Choosing "Your own" before there is a picture asks for one instead.
import { ChoiceCard, ChoiceGrid } from "@workstation/ui";
import { ImageOffIcon, ImageUpIcon } from "lucide-react";
import { setScene, useHome } from "./home.ts";
import { useOwnPicture } from "./own-picture.ts";
import { type Place, slotOf } from "./pixel-scene.ts";
import { PixelPlace, SAND_PICTURE, SCENES } from "./Scene.tsx";

export function ScenePicker({
  min,
  onUpload,
}: {
  /** The narrowest a scene's tile may be, in pixels. */
  min: number;
  /** Asks for a picture, when "Your own" is chosen with none yet. */
  onUpload: () => void;
}) {
  const home = useHome();
  const own = useOwnPicture();
  const slot = slotOf(new Date());
  const choose = (id: (typeof SCENES)[number]["id"]) =>
    id === "own" && own === undefined ? onUpload() : setScene(id);
  const thumbnail = (id: (typeof SCENES)[number]["id"]) =>
    id === "sand" ? (
      <img src={SAND_PICTURE} alt="" className="size-full object-cover" />
    ) : id === "own" ? (
      own === undefined ? (
        <span className="grid size-full place-items-center text-muted-foreground">
          <ImageUpIcon className="size-4" />
        </span>
      ) : (
        <img src={own} alt="" className="size-full object-cover" />
      )
    ) : id === "none" ? (
      <span className="grid size-full place-items-center bg-card text-muted-foreground">
        <ImageOffIcon className="size-4" />
      </span>
    ) : (
      <PixelPlace
        place={id as Place}
        slot={slot}
        className="size-full object-cover"
      />
    );
  return (
    <ChoiceGrid label="Home scene" min={min}>
      {SCENES.map((scene) => (
        <ChoiceCard
          key={scene.id}
          name={scene.title}
          chosen={home.scene === scene.id}
          onChoose={() => choose(scene.id)}
          preview={
            <span className="block aspect-video overflow-hidden rounded-lg bg-muted">
              {thumbnail(scene.id)}
            </span>
          }
        />
      ))}
    </ChoiceGrid>
  );
}
