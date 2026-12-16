// Workstation's mark, drawn in the current text colour so it follows the theme.
// The master file is docs/assets/logo.svg; the favicon is apps/web/public/favicon.svg.

const UPPER =
  "M8 23.242640687 A3 3 0 0 1 8.878679656 21.121320344 L20.121320344 9.878679656 A3 3 0 0 1 22.242640687 9 L48.757359313 9 A3 3 0 0 1 50.878679656 9.878679656 L55.121320344 14.121320344 A3 3 0 0 1 56 16.242640687 L56 18.12 A2.88 2.88 0 0 1 53.12 21 L39.242640687 21 A3 3 0 0 0 37.121320344 21.878679656 L30.878679656 28.121320344 A3 3 0 0 1 28.757359313 29 L11 29 A3 3 0 0 1 8 26Z";
const LOWER =
  "M8 40 A3 3 0 0 1 11 37 L32.071067812 37 A3 3 0 0 0 34.192388155 36.121320344 L40.435028843 29.878679656 A3 3 0 0 1 42.556349186 29 L53 29 A3 3 0 0 1 56 32 L56 40.757359313 A3 3 0 0 1 55.121320344 42.878679656 L43.878679656 54.121320344 A3 3 0 0 1 41.757359313 55 L15.242640687 55 A3 3 0 0 1 13.121320344 54.121320344 L8.878679656 49.878679656 A3 3 0 0 1 8 47.757359313Z";

export function Logo({
  size = 24,
  className,
}: {
  /** Width and height in pixels. */
  size?: number;
  className?: string;
}) {
  return (
    <svg
      role="img"
      aria-label="Workstation"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="currentColor"
      className={className}
    >
      <path d={UPPER} />
      <path d={LOWER} />
    </svg>
  );
}
