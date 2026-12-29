import { admin } from "../lib/admin";

import { db, localMode } from "../lib/db";
import { readFile } from "node:fs/promises";

import { z } from "zod";

export const folder = (e: boolean) => (e ? "rental-evidence" : "rental-art");
export async function readMedia(id: string | null, e: boolean) {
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
