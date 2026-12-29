import { traced } from "../../../rental/monitor";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { admin } from "../../../lib/admin";
import { allowedOrigin } from "../../../lib/request-origin";
import { db, localMode } from "../../../lib/db";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

import { logAction } from "../../../rental/store";
import { folder, readMedia } from "../../../rental/media";
async function handle(req: NextRequest) {
  if (Number(req.headers.get("content-length")) > 4300000)
    return Response.json({ error: "Request too large." }, { status: 413 });
  const user = await admin();
  if (!user || !allowedOrigin(req, true))
    return new Response(null, { status: 403 });
  const f = await req.formData(),
    file = f.get("file"),
    e = f.get("private") === "true";
  if (
    !(file instanceof File) ||
    file.size > 4000000 ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    return new Response(null, { status: 400 });
  try {
    const raw = Buffer.from(await file.arrayBuffer()),
      img = sharp(raw, { limitInputPixels: 24000000 }),
      meta = await img.metadata();
    if (!["png", "jpeg", "webp"].includes(meta.format || "")) throw Error();
    const content = await img
      .rotate()
      .resize({ width: 2000, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();
    const id = randomUUID(),
      name = folder(e);
    if (localMode()) {
      await mkdir(".escape-local/" + name, { recursive: true });
      await writeFile(".escape-local/" + name + "/" + id, content);
    } else {
      const result = await db()
        .storage.from(name)
        .upload(id, content, { contentType: "image/webp" });
      if (result.error) throw Error();
    }
    await logAction(user.id, "Upload " + name, id);
    return Response.json({ id, url: "/art/" + id });
  } catch {
    return new Response(null, { status: 400 });
  }
}
export async function GET(req: NextRequest) {
  return readMedia(req.nextUrl.searchParams.get("id"), true);
}

export const POST = traced("media", handle);
