// The field of slashes behind the opening. A row is a line of work, and what runs along it is a job.

import { calm, clamp } from "../lib/calm.ts";

const COLUMN = 11;
const ROW = 20;
/** Slashes of nearly one brightness are drawn as one path, which keeps a frame cheap. */
const LEVELS = 10;
const BRIGHTEST = 0.7;

interface Job {
  row: number;
  /** Its front, in columns. */
  at: number;
  speed: number;
  length: number;
  light: number;
}

const between = (low: number, high: number) =>
  low + Math.random() * (high - low);

export const field = (hero: HTMLElement, canvas: HTMLCanvasElement) => {
  const context = canvas.getContext("2d");
  if (!context) return;

  let width = 0;
  let height = 0;
  let columns = 0;
  let rows = 0;
  let rest: number[] = [];
  let jobs: Job[] = [];
  let pointer = { x: -999, y: -999 };
  /** Scrolling hurries the jobs for a moment. */
  let push = 0;
  let last = 0;
  let inView = true;
  let runs = false;

  const newJob = (anywhere: boolean): Job => ({
    row: Math.floor(between(0, rows)),
    at: anywhere ? between(-10, columns) : between(-40, -8),
    speed: between(5, 20),
    length: between(8, 34),
    light: between(0.35, 1),
  });

  const measure = () => {
    const box = canvas.getBoundingClientRect();
    const density = Math.min(devicePixelRatio || 1, 2);
    width = box.width;
    height = box.height;
    canvas.width = width * density;
    canvas.height = height * density;
    context.setTransform(density, 0, 0, density, 0, 0);
    columns = Math.ceil(width / COLUMN) + 1;
    rows = Math.ceil(height / ROW);
    rest = Array.from({ length: rows * columns }, (_, index) => {
      const column = index % columns;
      const row = (index - column) / columns;
      const wave =
        Math.sin(column * 0.05 + row * 1.7) +
        Math.sin(column * 0.021 - row * 2.3);
      return wave > 0.15 ? 0.1 + 0.07 * Math.random() : 0.03;
    });
    jobs = Array.from({ length: Math.round(rows * 0.8) }, () => newJob(true));
  };

  /** Brightest at the top right, and gone behind the words and at the lower edge. */
  const shownAt = (x: number, y: number) => {
    const across = x / width;
    const down = y / height;
    const top = clamp(1.12 - down * 1.35);
    const beside =
      width < 900
        ? 0.55 + 0.45 * clamp(0.35 - down, 0, 0.35)
        : 0.22 + 0.78 * clamp((across - 0.18) / 0.55);
    return top * Math.max(beside, clamp(0.17 - down, 0, 0.17) / 0.17);
  };

  const draw = (time: number) => {
    const seconds = Math.min(0.05, (time - last) / 1000 || 0);
    last = time;
    context.clearRect(0, 0, width, height);

    const glow = new Float32Array(rows * columns);
    jobs = jobs.map((job) => {
      const at = job.at + job.speed * seconds * (1 + push * 2.5);
      if (at - job.length > columns) return newJob(false);
      const from = Math.max(0, Math.floor(at - job.length));
      const to = Math.min(columns - 1, Math.floor(at));
      for (let column = from; column <= to; column++) {
        const near = 1 - (at - column) / job.length;
        const index = job.row * columns + column;
        glow[index] = Math.max(glow[index] ?? 0, near * near * job.light);
      }
      return { ...job, at };
    });

    const paths = Array.from({ length: LEVELS + 1 }, () => new Path2D());
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = column * COLUMN + (row % 2) * 4;
        const y = row * ROW + 12;
        const index = row * columns + column;
        const near = clamp(1 - Math.hypot(x - pointer.x, y - pointer.y) / 150);
        const breath =
          1 + 0.5 * Math.sin(time / 1400 + row * 0.9 + column * 0.06);
        const light =
          ((rest[index] ?? 0) * breath +
            (glow[index] ?? 0) * 0.8 +
            near * near * 0.3) *
          shownAt(x, y);
        if (light < 0.012) continue;
        const level = Math.round((light * LEVELS) / BRIGHTEST + 0.5);
        const path = paths[Math.min(LEVELS, level)];
        path?.moveTo(x, y + 5);
        path?.lineTo(x + 5, y - 5);
      }
    }
    context.lineWidth = 1.3;
    context.lineCap = "round";
    paths.forEach((path, level) => {
      if (level === 0) return;
      const light = (level / LEVELS) * BRIGHTEST;
      context.strokeStyle = `rgba(236, 238, 245, ${light.toFixed(3)})`;
      context.stroke(path);
    });
  };

  const frame = (time: number) => {
    if (!inView || document.hidden) {
      runs = false;
      return;
    }
    draw(time);
    push *= 0.94;
    requestAnimationFrame(frame);
  };
  const start = () => {
    if (runs || calm) return;
    runs = true;
    requestAnimationFrame(frame);
  };

  new ResizeObserver(() => {
    measure();
    draw(performance.now());
    start();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? false;
    if (inView) start();
  }).observe(canvas);
  document.addEventListener("visibilitychange", start);

  hero.addEventListener("pointermove", (event) => {
    const box = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - box.left, y: event.clientY - box.top };
  });
  hero.addEventListener("pointerleave", () => {
    pointer = { x: -999, y: -999 };
  });
  let from = scrollY;
  addEventListener(
    "scroll",
    () => {
      push = Math.min(3, push + Math.abs(scrollY - from) / 120);
      from = scrollY;
    },
    { passive: true },
  );
};
