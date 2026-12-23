// A 3D model to look at from all sides (three.js, which loads only where a screen uses it): glTF and GLB, STL, OBJ and
// PLY. Drag turns it, the wheel comes closer, the right button moves it, and the arrow keys turn it too.
import { cn, IconButton, Spinner } from "@workstation/ui";
import { BoxIcon, Grid3x3Icon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  GridHelper,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

export type ModelKind = "glb" | "gltf" | "stl" | "obj" | "ply";

export type ModelProps = {
  /** What it shows, for those who hear it. */
  label: string;
  /** The file, such as from `ctx.file(path)`. */
  file: Blob | undefined;
  /** What the file is, by the end of its name. */
  kind: ModelKind;
  /** Give it a height. */
  className?: string;
};

const plain = () =>
  new MeshStandardMaterial({
    color: 0xb8bcc4,
    roughness: 0.65,
    metalness: 0.1,
    side: DoubleSide,
  });

async function read(file: Blob, kind: ModelKind): Promise<Object3D> {
  if (kind === "obj") {
    const model = new OBJLoader().parse(await file.text());
    model.traverse((item) => {
      if (item instanceof Mesh) item.material = plain();
    });
    return model;
  }
  const bytes = await file.arrayBuffer();
  if (kind === "glb" || kind === "gltf")
    return (await new GLTFLoader().parseAsync(bytes, "")).scene;
  const geometry =
    kind === "stl"
      ? new STLLoader().parse(bytes)
      : new PLYLoader().parse(bytes);
  if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
  const material = plain();
  if (geometry.hasAttribute("color")) {
    material.vertexColors = true;
    material.color.set(0xffffff);
  }
  const model = new Group().add(new Mesh(geometry, material));
  // These are drawn with up along z.
  model.rotation.x = -Math.PI / 2;
  return model;
}

/** Gives back what the graphics card holds for a model. */
function drop(model: Object3D): void {
  model.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    if (item.geometry instanceof BufferGeometry) item.geometry.dispose();
    for (const material of [item.material].flat()) {
      if (!(material instanceof Material)) continue;
      for (const value of Object.values(material))
        if (value instanceof Texture) value.dispose();
      material.dispose();
    }
  });
}

type Stage = {
  show(model: Object3D): void;
  home(): void;
  wires(on: boolean): void;
  grid(on: boolean): void;
  turn(right: number, up: number): void;
  end(): void;
};

function stageIn(place: HTMLElement): Stage {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.domElement.style.display = "block";
  place.append(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.01, 1000);
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 5, 4);
  const back = new DirectionalLight(0xffffff, 0.8);
  back.position.set(-4, 2, -3);
  scene.add(new HemisphereLight(0xffffff, 0x667080, 1.6), sun, back);
  const controls = new OrbitControls(camera, renderer.domElement);
  // It is always two units large, whatever the file's own size, so one floor fits all.
  const floor = new GridHelper(6, 12, new Color(0x888888), new Color(0x888888));
  floor.material.transparent = true;
  floor.material.opacity = 0.25;
  scene.add(floor);
  let model: Object3D | undefined;
  let wired = false;
  let asked = 0;
  // Drawn only when something changed, so a model that rests costs nothing.
  const draw = () => {
    if (asked !== 0) return;
    asked = requestAnimationFrame(() => {
      asked = 0;
      renderer.render(scene, camera);
    });
  };
  controls.addEventListener("change", draw);
  /** From its middle to its farthest corner. */
  let radius = 1.4;
  const home = () => {
    const far =
      (radius / Math.sin((camera.fov * Math.PI) / 360)) *
      Math.max(1, 1 / camera.aspect);
    camera.position.set(0.55, 0.4, 0.73).setLength(far);
    controls.target.set(0, 0, 0);
    controls.update();
    draw();
  };
  const wire = () =>
    model?.traverse((item) => {
      if (!(item instanceof Mesh)) return;
      for (const material of [item.material].flat())
        if ("wireframe" in material) material.wireframe = wired;
    });
  const watch = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = place;
    if (clientWidth === 0 || clientHeight === 0) return;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    draw();
  });
  watch.observe(place);
  home();
  return {
    show: (next) => {
      if (model !== undefined) {
        scene.remove(model);
        for (const item of model.children) drop(item);
      }
      const box = new Box3().setFromObject(next);
      const size = box.getSize(new Vector3());
      const most = Math.max(size.x, size.y, size.z) || 1;
      const middle = box.getCenter(new Vector3());
      const holder = new Group().add(next);
      next.position.sub(middle);
      holder.scale.setScalar(2 / most);
      floor.position.y = -size.y / most;
      radius = size.length() / most;
      model = holder;
      scene.add(holder);
      wire();
      home();
    },
    home,
    wires: (on) => {
      wired = on;
      wire();
      draw();
    },
    grid: (on) => {
      floor.visible = on;
      draw();
    },
    turn: (right, up) => {
      const from = camera.position.clone().sub(controls.target);
      from.applyAxisAngle(new Vector3(0, 1, 0), right);
      const side = new Vector3().crossVectors(from, camera.up).normalize();
      const tilted = from.clone().applyAxisAngle(side, up);
      // Never over the top, where left and right would change sides.
      if (Math.abs(tilted.clone().normalize().y) < 0.98) from.copy(tilted);
      camera.position.copy(controls.target).add(from);
      controls.update();
      draw();
    },
    end: () => {
      cancelAnimationFrame(asked);
      watch.disconnect();
      controls.dispose();
      if (model !== undefined) drop(model);
      floor.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

export function ModelView({ label, file, kind, className }: ModelProps) {
  const place = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(null);
  const [state, setState] = useState<"reading" | "shown" | string>("reading");
  const [wires, setWires] = useState(false);
  const [grid, setGrid] = useState(true);

  useEffect(() => {
    if (place.current === null) return;
    try {
      stage.current = stageIn(place.current);
    } catch {
      setState("3D is not available here.");
    }
    return () => {
      stage.current?.end();
      stage.current = null;
    };
  }, []);
  useEffect(() => {
    if (file === undefined || stage.current === null) return;
    let live = true;
    setState("reading");
    read(file, kind).then(
      (model) => {
        if (!live) return drop(model);
        stage.current?.show(model);
        setState("shown");
      },
      () => live && setState("This model could not be read."),
    );
    return () => {
      live = false;
    };
  }, [file, kind]);
  useEffect(() => stage.current?.wires(wires), [wires]);
  useEffect(() => stage.current?.grid(grid), [grid]);

  return (
    <div
      className={cn(
        "relative min-h-0 overflow-hidden rounded-lg bg-muted/40",
        className,
      )}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: an image that is turned */}
      <div
        ref={place}
        role="img"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys turn it
        tabIndex={0}
        onKeyDown={(event) => {
          const by = {
            ArrowLeft: [-0.2, 0],
            ArrowRight: [0.2, 0],
            ArrowUp: [0, 0.15],
            ArrowDown: [0, -0.15],
          }[event.key];
          if (by === undefined) return;
          event.preventDefault();
          stage.current?.turn(by[0] ?? 0, by[1] ?? 0);
        }}
        className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />
      {state === "shown" ? null : (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          {state === "reading" ? <Spinner /> : state}
        </div>
      )}
      <div className="absolute top-2 right-2 flex gap-0.5">
        <IconButton
          label="Lines only"
          aria-pressed={wires}
          className={cn(wires && "bg-muted")}
          onClick={() => setWires(!wires)}
        >
          <BoxIcon />
        </IconButton>
        <IconButton
          label="Floor"
          aria-pressed={grid}
          className={cn(grid && "bg-muted")}
          onClick={() => setGrid(!grid)}
        >
          <Grid3x3Icon />
        </IconButton>
        <IconButton label="As at first" onClick={() => stage.current?.home()}>
          <RotateCcwIcon />
        </IconButton>
      </div>
    </div>
  );
}
