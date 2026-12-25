import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { admin } from "../../../lib/admin";
import { allowedOrigin } from "../../../lib/request-origin";
import { db, localMode } from "../../../lib/db";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { z } from "zod";
import { readState, commit } from "../../../rental/store";
const folder = (e: boolean) => (e ? "rental-evidence" : "rental-art");
export async function POST(req: NextRequest) {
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
    const state = await readState();
    await commit(state, user.id, "Upload " + name, id);
    return Response.json({ id, url: "/art/" + id });
  } catch {
    return new Response(null, { status: 400 });
  }
}
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id"),
    e = req.nextUrl.searchParams.get("kind") !== "art";
  if (!z.string().uuid().safeParse(id).success || (e && !(await admin())))
    return new Response(null, { status: 403 });
  const name = folder(e);
  try {
    const bytes = localMode()
      ? await readFile(".escape-local/" + name + "/" + id)
      : await (await db().storage.from(name).download(id!)).data?.arrayBuffer();
    if (!bytes) throw Error();
    return new Response(bytes, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": e ? "private, no-store" : "public, max-age=86400",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
