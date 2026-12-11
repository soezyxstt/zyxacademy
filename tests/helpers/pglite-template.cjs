const { createHash } = require("node:crypto");
const { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

const root = resolve(__dirname, "../..");
const migrationsDirectory = resolve(root, "drizzle-postgres");

let template;
let migrationInfoCache;

function migrationInfo() {
 if (migrationInfoCache) return migrationInfoCache;
 const files = readdirSync(migrationsDirectory).filter(file => file.endsWith(".sql")).sort();
 // Keep this hash identical to templateCachePath() in tests/helpers/postgres.ts so
 // the TypeScript and CommonJS fixtures share one on-disk template.
 const hash = createHash("sha256");
 for (const file of files) {
  hash.update(file);
  hash.update("\0");
  hash.update(readFileSync(resolve(migrationsDirectory, file)));
  hash.update("\0");
 }
 const cachePath = resolve(process.cwd(), ".cache", "pglite", `template-${hash.digest("hex").slice(0, 16)}.tar`);
 migrationInfoCache = { files, cachePath };
 return migrationInfoCache;
}

function readDiskTemplate(cachePath) {
 try {
  if (!existsSync(cachePath)) return undefined;
  return new Blob([readFileSync(cachePath)]);
 } catch {
  return undefined;
 }
}

async function writeDiskTemplate(cachePath, blob) {
 let temp;
 try {
  mkdirSync(resolve(cachePath, ".."), { recursive: true });
  temp = `${cachePath}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temp, Buffer.from(await blob.arrayBuffer()));
  renameSync(temp, cachePath);
 } catch {
  // Non-writable cache directories and concurrent writers fall back safely.
  if (temp) {
   try {
    unlinkSync(temp);
   } catch {}
  }
 }
}

async function migrateFixture(client, files) {
 for (const file of files) {
  await client.exec(readFileSync(resolve(migrationsDirectory, file), "utf8"));
 }
}

/**
 * Create a migrated PGlite client, reusing the cached template tar when present.
 * The first caller on a cold cache gets the client that ran the migrations, so
 * no second WASM database is booted just to reload the template.
 */
async function createMigratedPGlite(options = {}) {
 const { files, cachePath } = migrationInfo();
 if (!template) {
  const cached = readDiskTemplate(cachePath);
  if (cached) {
   template = Promise.resolve(cached);
  } else {
   const first = PGlite.create(options);
   template = first.then(async client => {
    await migrateFixture(client, files);
    const blob = await client.dumpDataDir("none");
    await writeDiskTemplate(cachePath, blob);
    return blob;
   });
   try {
    await template;
    return first;
   } catch (error) {
    await first.then(client => client.close()).catch(() => undefined);
    template = undefined;
    throw error;
   }
  }
 }
 let blob;
 try {
  blob = await template;
 } catch (error) {
  template = undefined;
  throw error;
 }
 return PGlite.create({ ...options, loadDataDir: blob });
}

module.exports = { createMigratedPGlite };
