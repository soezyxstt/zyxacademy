import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

const pg = new PGlite();
const db = drizzle(pg);
const upload = mock(async (_bytes: Uint8Array, _name: string, _mime: string, _options: { key: string }) => {});
const remove = mock(async (_key: string) => {});
const render = mock(async () => new Uint8Array([37, 80, 68, 70]));
const recordOfflineChange = mock(async () => {});
mock.module("@/db", () => ({ db }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: "fixture-admin", role: "admin" } }) } } }));
mock.module("@/lib/storage", () => ({ storage: { upload, delete: remove } }));
mock.module("@/lib/offline/server-events", () => ({ recordOfflineChange }));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/bundle/product-diktat-pdf", () => ({
  compileCanonicalDiktatHtml: () => "<p>Fixture</p>",
  renderProductDiktatPdf: render,
}));
const { POST } = await import("@/app/api/admin/diktats/[id]/pdf/route");

beforeAll(async () => {
  await pg.exec(`
    create table mata_kuliah (id text primary key, code text);
    create table diktat_materi (
      id text primary key, title text, content_markdown text, version bigint,
      generation_hash text, mata_kuliah_id text, status text, file_key text, updated_at timestamptz
    );
    create table impor_bundle (id text primary key, bundle_type text, version bigint);
    create table item_impor_bundle (id text primary key, impor_bundle_id text, entity_type text,
      entity_id text, entity_version bigint, status text);
    create table pengguna (id text primary key, status text not null default 'active');
    create table peran (id text primary key, code text not null);
    create table pengguna_peran (id text primary key, pengguna_id text, peran_id text);
    insert into peran values ('peran-admin', 'admin');
    insert into pengguna values ('fixture-admin', 'active');
    insert into pengguna_peran values ('fixture-membership', 'fixture-admin', 'peran-admin');
    insert into mata_kuliah values ('course', 'COURSE');
    insert into diktat_materi values
      ('canonical:v2', 'Canonical', 'Text', 2, 'hash-1', 'course', 'published', 'signed.pdf', now()),
      ('legacy', 'Legacy', 'Text', 1, 'hash-2', 'course', 'published', 'old.pdf', now()),
      ('pending', 'Pending', 'Text', 1, 'hash-3', 'course', 'draft', 'pending.pdf', now());
    insert into impor_bundle values ('v4', 'product', 4), ('v3', 'product', 3);
    insert into item_impor_bundle values
      ('signed-item', 'v4', 'diktat', 'canonical', 2, 'published'),
      ('legacy-item', 'v3', 'diktat', 'legacy', 1, 'published');
  `);
});
afterAll(() => pg.close());

async function post(id: string) {
  return POST(new Request("https://staging.zyxacademy.com/api/admin/diktats/" + id + "/pdf", { method: "POST" }),
    { params: Promise.resolve({ id }) });
}

test("the admin POST keeps a bundle-backed Diktat's signed file key and leaves legacy generation available", async () => {
  const denied = await post("canonical:v2");
  expect(denied.status).toBe(409);
  expect(await denied.json()).toEqual({ error: "DIKTAT_BUNDLE_PDF_REQUIRED" });
  expect(render).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  expect((await pg.query("select file_key from diktat_materi where id = 'canonical:v2'")).rows)
    .toEqual([{ file_key: "signed.pdf" }]);

  const legacy = await post("legacy");
  expect(legacy.status).toBe(200);
  const { fileKey } = await legacy.json();
  expect(fileKey).toEndWith(".pdf");
  expect((await pg.query("select file_key from diktat_materi where id = 'legacy'")).rows)
    .toEqual([{ file_key: fileKey }]);
  expect(recordOfflineChange).toHaveBeenCalledTimes(1);
});

test("bundle ownership added during rendering rejects the write and deletes the unused upload", async () => {
  render.mockImplementationOnce(async () => {
    await pg.exec("insert into item_impor_bundle values ('pending-item', 'v4', 'diktat', 'pending', 1, 'draft')");
    return new Uint8Array([37, 80, 68, 70]);
  });
  const response = await post("pending");
  expect(response.status).toBe(409);
  expect(remove).toHaveBeenCalledWith(upload.mock.calls.at(-1)?.[3].key);
  expect((await pg.query("select file_key from diktat_materi where id = 'pending'")).rows)
    .toEqual([{ file_key: "pending.pdf" }]);
});
