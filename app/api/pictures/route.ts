import { NextResponse } from "next/server";
import { addPicture, listPictures, ValidationError } from "@/lib/services/pictures";
import { listQuerySchema, titleSchema } from "@/lib/validation";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

// ADR-0003 / docs/api/pictures.md: paged metadata list (decrypted titles, never image bytes).
export async function GET(req: Request) {
  const query = listQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!query.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });
  try {
    return NextResponse.json(await listPictures(query.data), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });
    logError("GET /api/pictures", e);
    return NextResponse.json({ error: "Could not load pictures." }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ValidationError("Please choose a picture.");
    const raw = form.get("title");
    const title = titleSchema.safeParse(typeof raw === "string" ? raw : "");
    if (!title.success) throw new ValidationError("Title is too long (max 120 characters).");
    const result = await addPicture(Buffer.from(await file.arrayBuffer()), title.data);
    // ADR-0004: body is exactly { error, code, id }: no title, hash, size or date.
    if (result.kind === "duplicate") {
      return NextResponse.json(
        { error: "This picture is already in your gallery.", code: "duplicate", id: result.id },
        { status: 409, headers: NO_STORE },
      );
    }
    return NextResponse.json({ id: result.id }, { status: 201 });
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    logError("POST /api/pictures", e);
    return NextResponse.json({ error: "Could not save the picture." }, { status: 500 });
  }
}
