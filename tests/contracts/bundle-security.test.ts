import { describe, expect, it } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { readSecureZip, ZipSecurityError } from "@/lib/bundle/zip-reader";

function makeZip(files: Record<string, Uint8Array | [Uint8Array, { os?: number; attrs?: number }]>): Uint8Array {
  return zipSync(files);
}

function withDeclaredUncompressedSize(bytes: Uint8Array, size: number): Uint8Array {
  const patched = new Uint8Array(bytes);
  const view = new DataView(patched.buffer, patched.byteOffset, patched.byteLength);
  let patchedLocal = false;
  let patchedCentral = false;
  for (let offset = 0; offset + 4 <= patched.length; offset += 1) {
    if (patched[offset] !== 0x50 || patched[offset + 1] !== 0x4b) continue;
    if (!patchedLocal && patched[offset + 2] === 0x03 && patched[offset + 3] === 0x04) {
      view.setUint32(offset + 18, size, true);
      patchedLocal = true;
    } else if (!patchedCentral && patched[offset + 2] === 0x01 && patched[offset + 3] === 0x02) {
      view.setUint32(offset + 24, size, true);
      patchedCentral = true;
    }
    if (patchedLocal && patchedCentral) break;
  }
  return patched;
}

function expectSecurityFailure(bytes: Uint8Array, code: ZipSecurityError["code"], limits?: Parameters<typeof readSecureZip>[1]) {
  try {
    readSecureZip(bytes, limits);
    throw new Error("expected ZIP security failure");
  } catch (error) {
    expect(error).toBeInstanceOf(ZipSecurityError);
    expect((error as ZipSecurityError).code).toBe(code);
  }
}

describe("Plan 006 strict ZIP security boundary", () => {
  it("reads safe UTF-8 files and returns a deterministic archive checksum", () => {
    const bytes = makeZip({ "manifest.json": strToU8("{}"), "entities/ideas.json": strToU8("[]") });
    const first = readSecureZip(bytes);
    const second = readSecureZip(bytes);
    expect([...first.files.keys()]).toEqual(["manifest.json", "entities/ideas.json"]);
    expect(first.checksum).toBe(second.checksum);
    expect(first.totalUncompressedBytes).toBe(4);
  });

  it("rejects traversal, absolute paths, and duplicate normalized paths", () => {
    expectSecurityFailure(makeZip({ "../manifest.json": strToU8("{}") }), "ZIP_PATH_TRAVERSAL");
    expectSecurityFailure(makeZip({ "/manifest.json": strToU8("{}") }), "ZIP_ABSOLUTE_PATH");
    expectSecurityFailure(makeZip({ "./manifest.json": strToU8("{}"), "manifest.json": strToU8("{}") }), "ZIP_DUPLICATE_PATH");
  });

  it("rejects symlinks, executable content, nested archives, and unsupported methods", () => {
    expectSecurityFailure(makeZip({ "link.txt": [strToU8("target"), { os: 3, attrs: 0o120777 << 16 }] }), "ZIP_SYMLINK");
    expectSecurityFailure(makeZip({ "run.sh": strToU8("echo unsafe") }), "ZIP_EXECUTABLE");
    expectSecurityFailure(makeZip({ "nested.zip": strToU8("not extracted") }), "ZIP_NESTED_ARCHIVE");
  });

  it("enforces per-file, total-size, and compression-ratio limits", () => {
    const bytes = makeZip({ "large.json": strToU8("x".repeat(128)) });
    expectSecurityFailure(bytes, "ZIP_FILE_LIMIT", { maxFileBytes: 32 });
    expectSecurityFailure(bytes, "ZIP_FILE_LIMIT", { maxUncompressedBytes: 32 });
    expectSecurityFailure(bytes, "ZIP_COMPRESSION_LIMIT", { maxCompressionRatio: 1 });
  });

  it("rejects a lying header whose actual inflated output exceeds the declared size", () => {
    const payload = new Uint8Array(100_000);
    let state = 0x12345678;
    for (let index = 0; index < payload.length; index += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      payload[index] = state >>> 24;
    }
    const valid = makeZip({ "payload.txt": payload });
    const lying = withDeclaredUncompressedSize(valid, 16);
    expectSecurityFailure(lying, "ZIP_COMPRESSION_LIMIT");

    const archive = readSecureZip(valid);
    expect(archive.files.get("payload.txt")).toEqual(payload);
    expect(archive.totalUncompressedBytes).toBe(100_000);
  });

  it("enforces the running total across entries before adding the next entry", () => {
    const bytes = makeZip({ "a.txt": strToU8("x".repeat(64)), "b.txt": strToU8("y".repeat(64)) });
    expectSecurityFailure(bytes, "ZIP_FILE_LIMIT", { maxUncompressedBytes: 100 });

    const archive = readSecureZip(makeZip({ "empty.txt": new Uint8Array(0) }));
    expect(archive.files.get("empty.txt")?.byteLength).toBe(0);
  });
});
