import { NextResponse } from "next/server";
import { getPictureImage } from "@/lib/services/pictures";
import { idSchema } from "@/lib/validation";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id." }, { status: 400 });
  try {
    const img = await getPictureImage(id.data);
    if (!img) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const headers: Record<string, string> = {
      "Content-Type": img.mime,
      // ADR-0003: decrypted bytes must not persist in browser/shared caches; deletes take effect immediately.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    };
    // Opening an SVG URL directly downloads it instead of rendering on our origin (<img> ignores this header).
    if (img.mime === "image/svg+xml") headers["Content-Disposition"] = 'attachment; filename="picture.svg"';
    return new NextResponse(new Uint8Array(img.bytes), { headers });
  } catch (e) {
    logError("GET /api/pictures/[id]/image", e);
    return NextResponse.json({ error: "Could not load the picture." }, { status: 500 });
  }
}
