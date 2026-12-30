// A QR code, always dark on white with its white edge: a camera does not read it in the theme's colours.
import { encode } from "uqr";

export function QrCode({ text, label }: { text: string; label: string }) {
  // Two modules at the edge, and as many of the white card around it as the standard asks.
  const { data, size } = encode(text, { ecc: "L", border: 2 });
  const path = data
    .flatMap((row, y) =>
      row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")),
    )
    .join("");
  return (
    <div className="rounded-xl bg-white p-3">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="block size-64 max-w-full"
      >
        <path d={path} fill="black" />
      </svg>
    </div>
  );
}
