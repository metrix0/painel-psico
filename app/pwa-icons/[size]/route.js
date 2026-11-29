import { ImageResponse } from "next/og";

const SIZES = { "180": 180, "192": 192, "512": 512, maskable: 512 };
const BRAIN_PATHS = ["M12 6a3 3 0 0 0-5.8-1A3.5 3.5 0 0 0 4.5 11 3.5 3.5 0 0 0 6 17a3 3 0 0 0 6 1.5V6Z","M12 6a3 3 0 0 1 5.8-1 3.5 3.5 0 0 1 1.7 6 3.5 3.5 0 0 1-1.5 6 3 3 0 0 1-6 1.5V6Z","M9 8.5a2.8 2.8 0 0 0-2.5 3M15 8.5a2.8 2.8 0 0 1 2.5 3M9.5 15.5a2.5 2.5 0 0 1-2-2M14.5 15.5a2.5 2.5 0 0 0 2-2"];

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(SIZES).map(size => ({ size }));
}

export async function GET(_request, { params }) {
  const { size } = await params;
  if (!Object.hasOwn(SIZES, size)) return new Response(null, { status: 404 });
  const pixels = SIZES[size];
  const mark = Math.round(pixels * (size === "maskable" ? 0.56 : 0.64));
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#2f6652" }}>
      <svg width={mark} height={mark} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {BRAIN_PATHS.map(d => <path key={d} d={d} />)}
      </svg>
    </div>, { width: pixels, height: pixels }
  );
}
