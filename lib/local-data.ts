import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

export const localAdmin = {
  id: "df4ec76c-1f6d-4acd-a02b-3e25897a9c8a",
  email: "admin@escape.test",
};
const directory =
  process.env.ESCAPE_LOCAL_DATA_DIR || join(process.cwd(), ".escape-local");
const sessionKeyFile = join(directory, "session-key");
const local = globalThis as typeof globalThis & {
  escapeLocal?: Promise<PGlite>;
};

async function open() {
  await mkdir(directory, { recursive: true });
  const db = new PGlite(join(directory, "database"), {
    extensions: { btree_gist, pgcrypto },
  });
  await db.exec(`create schema if not exists auth;
    create table if not exists auth.users(id uuid primary key);
    create schema if not exists storage;
    create table if not exists storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    do $$ begin
      if not exists(select from pg_roles where rolname='anon') then
        create role anon; create role authenticated; create role service_role;
      end if;
    end $$;
    create table if not exists escape_local_migrations(name text primary key);`);
  // Only the disposable PGlite fixture rehearses pending upgrades automatically.
  for (const migrations of [
    join(process.cwd(), "supabase", "migrations"),
    join(process.cwd(), "docs", "pending-sql"),
  ]) {
    for (const name of (await readdir(migrations))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      const sql = await readFile(join(migrations, name), "utf8");
      await db.transaction(async (tx) => {
        if (
          (
            await tx.query(
              "select 1 from escape_local_migrations where name=$1",
              [name],
            )
          ).rows.length
        )
          return;
        await tx.exec(sql);
        await tx.query("insert into escape_local_migrations values($1)", [name]);
      });
    }
  }
  await db.query("insert into auth.users values($1) on conflict do nothing", [
    localAdmin.id,
  ]);
  await db.query(
    "insert into profiles values($1,'admin') on conflict do nothing",
    [localAdmin.id],
  );
  try {
    await writeFile(
      sessionKeyFile,
      randomBytes(18).toString("base64url") + "\n",
      { flag: "wx", mode: 0o600 },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return db;
}

function identifier(name: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw Error("Unsupported local query");
  return '"' + name + '"';
}

export async function localFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/rest/v1/"))
      return Response.json(
        {
          message:
            "Local preview uses files bundled in the project for images.",
        },
        { status: 501 },
      );
    local.escapeLocal ??= open().catch((error) => {
      local.escapeLocal = undefined;
      throw error;
    });
    const db = await local.escapeLocal;
    const path = url.pathname.slice("/rest/v1/".length);
    if (path.startsWith("rpc/")) {
      const args = await req.json();
      const keys = Object.keys(args);
      const fn = path.slice(4);
      const call =
        "public." +
        identifier(fn) +
        "(" +
        keys.map((key, i) => identifier(key) + " => $" + (i + 1)).join(", ") +
        ")";
      const values = Object.values(args);
      if (
        ["arena_availability_calendar", "arena_coupon_catalog"].includes(fn)
      ) {
        const { rows } = await db.query<{ data: unknown }>(
          "select " + call + " as data",
          values,
        );
        return Response.json(rows.map((row) => row.data));
      }
      if (["arena_slots", "arena_days"].includes(fn))
        return Response.json(
          (await db.query("select * from " + call, values)).rows,
        );
      const result = await db.query<{ result: unknown }>(
        "select to_jsonb(" + call + ") as result",
        values,
      );
      return Response.json(result.rows[0]?.result ?? null);
    }
    const table = "public." + identifier(path);
    const query = url.searchParams;
    const values: unknown[] = [];
    function bind(value: unknown) {
      values.push(value);
      return "$" + values.length;
    }
    if (req.method === "POST") {
      const row = await req.json();
      const columns = Object.keys(row).map(identifier);
      const params = Object.values(row).map(bind);
      const merge = req.headers
        .get("prefer")
        ?.includes("resolution=merge-duplicates");
      const conflict = merge
        ? " on conflict (id) do update set " +
          columns
            .filter((c) => c !== '"id"')
            .map((c) => c + "=excluded." + c)
            .join(",")
        : "";
      await db.query(
        "insert into " +
          table +
          " (" +
          columns.join(",") +
          ") values (" +
          params.join(",") +
          ")" +
          conflict,
        values,
      );
      return new Response(null, { status: 204 });
    }
    const patch = req.method === "PATCH" ? await req.json() : undefined;
    const assignments = patch
      ? Object.entries(patch)
          .map(([key, value]) => identifier(key) + "=" + bind(value))
          .join(",")
      : "";
    const conditions = [...query.entries()].flatMap(([column, filter]) => {
      if (["select", "order", "limit"].includes(column)) return [];
      if (filter === "is.null") return [identifier(column) + " is null"];
      if (filter.startsWith("eq."))
        return [identifier(column) + "=" + bind(filter.slice(3))];
      throw Error("Unsupported local filter");
    });
    const where = conditions.length ? " where " + conditions.join(" and ") : "";
    if (req.method === "PATCH" || req.method === "DELETE") {
      if (!where) throw Error("Missing update filter");
      await db.query(
        (patch
          ? "update " + table + " set " + assignments
          : "delete from " + table) + where,
        values,
      );
      return new Response(null, { status: 204 });
    }
    const selection = query.get("select") || "*";
    const columns =
      selection === "*"
        ? selection
        : selection.split(",").map(identifier).join(",");
    const sort = query.get("order");
    const order = sort
      ? " order by " +
        sort
          .split(",")
          .map((field) => {
            const [column, dir] = field.split(".");
            return identifier(column) + (dir === "desc" ? " desc" : " asc");
          })
          .join(",")
      : "";
    const limit = query.has("limit")
      ? " limit " + bind(Number(query.get("limit")))
      : "";
    const { rows } = await db.query(
      "select " + columns + " from " + table + where + order + limit,
      values,
    );
    return Response.json(
      req.headers.get("accept")?.includes("vnd.pgrst.object")
        ? (rows[0] ?? null)
        : rows,
    );
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (!code) console.error("Local database request failed", error);
    return Response.json(
      { code, message: "Local database request failed." },
      { status: code === "23505" ? 409 : 400 },
    );
  }
}

async function adminSecret() {
  return (await readFile(sessionKeyFile, "utf8")).trim();
}
const digest = (value: string) => createHash("sha256").update(value).digest();
export async function localSignIn(email: string, password: string) {
  const secret = process.env.ESCAPE_DEV_PASSWORD;
  if (!secret || secret.length < 12) return null;
  if (
    email.toLowerCase() !== localAdmin.email ||
    !timingSafeEqual(digest(secret), digest(password))
  )
    return null;
  const until = String(Math.floor(Date.now() / 1000) + 3600);
  const signature = createHmac("sha256", await adminSecret())
    .update(until)
    .digest("hex");
  return { access_token: until + "." + signature, expires_in: 3600 };
}

export async function localUser(token: string) {
  if (!/^\d{10}\.[0-9a-f]{64}$/.test(token)) return null;
  const [until, signature] = token.split(".");
  if (Number(until) <= Date.now() / 1000) return null;
  const expected = createHmac("sha256", await adminSecret())
    .update(until)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"))
    ? localAdmin
    : null;
}
