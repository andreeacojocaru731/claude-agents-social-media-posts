import { NextResponse } from "next/server";
import { getPictureById, removePicture } from "@/lib/services/pictures";
import { idSchema } from "@/lib/validation";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

// ADR-0004 s. 9: metadata of one picture (same shape as a list item), used by the duplicate notice.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id." }, { status: 400, headers: NO_STORE });
  try {
    const picture = await getPictureById(id.data);
    return picture
      ? NextResponse.json(picture, { headers: NO_STORE })
      : NextResponse.json({ error: "Not found." }, { status: 404, headers: NO_STORE });
  } catch (e) {
    logError("GET /api/pictures/[id]", e);
    return NextResponse.json({ error: "Could not load the picture." }, { status: 500, headers: NO_STORE });
  }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id." }, { status: 400 });
  try {
    const ok = await removePicture(id.data);
    return ok ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: "Not found." }, { status: 404 });
  } catch (e) {
    logError("DELETE /api/pictures/[id]", e);
    return NextResponse.json({ error: "Could not delete the picture." }, { status: 500 });
  }
}
