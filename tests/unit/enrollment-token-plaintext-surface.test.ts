import { createHash } from "node:crypto";
import { expect, mock, test } from "bun:test";

// Pure-function surface for plan 040. Database modules are stubbed because
// group-tools, domain-groups and search-backfill import a live db handle.
mock.module("server-only", () => ({}));
mock.module("@/lib/db", () => ({ db: {} }));
mock.module("@/db", () => ({ db: {} }));
mock.module("@/jobs/client", () => ({ inngest: { send: async () => undefined } }));

const { hashEnrollmentTokenCode: hashFromGroupTools, redactActivationToken } = await import("@/lib/admin-mcp/group-tools");
const { redactActivationTokens } = await import("@/lib/admin-mcp/sensitive-data");
const { hashEnrollmentTokenCode: hashFromDomainGroups } = await import("@/lib/admin-ops-ai/domain-groups");
const { buildEnrollmentTokenSearchDocument } = await import("@/scripts/search-backfill");

// Obvious fake fixtures only; never real token values.
const legacyToken = "Zyx-ABCDEF12-5-2";
const currentToken = "Zyx-0123456789ABCDEF0123456789ABCDEF-5-2";
const ordinaryHex = "0123456789abcdef0123456789abcdef";

test("activation token redaction masks legacy 8-char and current 32-char tokens", () => {
  expect(redactActivationToken(`Kelompok ${legacyToken} selesai`)).toBe("Kelompok Token aktivasi selesai");
  expect(redactActivationToken(`Kelompok ${currentToken} selesai`)).toBe("Kelompok Token aktivasi selesai");
  expect(redactActivationTokens({ label: currentToken })).toEqual({ label: "Token aktivasi" });
  expect(redactActivationTokens([legacyToken, currentToken])).toEqual(["Token aktivasi", "Token aktivasi"]);
});

test("activation token redaction leaves ordinary hex strings and non-token shapes untouched", () => {
  expect(redactActivationToken(ordinaryHex)).toBe(ordinaryHex);
  expect(redactActivationToken("Zyx-0123456789ABCDEF-5-2")).toBe("Zyx-0123456789ABCDEF-5-2");
  expect(redactActivationTokens({ label: ordinaryHex })).toEqual({ label: ordinaryHex });
});

test("local hash helpers match the plan 004 SHA-256 hex algorithm exactly", () => {
  for (const fixture of [legacyToken, currentToken]) {
    const expected = createHash("sha256").update(fixture).digest("hex");
    expect(hashFromGroupTools(fixture)).toBe(expected);
    expect(hashFromDomainGroups(fixture)).toBe(expected);
    expect(hashFromGroupTools(fixture)).toMatch(/^[0-9a-f]{64}$/);
  }
});

test("enrollment token search document builder contains no token material", () => {
  const doc = buildEnrollmentTokenSearchDocument({ id: "token-fixture-1", capacity: 5 });
  const serialized = JSON.stringify(doc);
  expect(serialized).not.toContain(legacyToken);
  expect(serialized).not.toContain(currentToken);
  expect(serialized).not.toContain("ABCDEF12");
  expect(serialized).not.toContain("0123456789ABCDEF0123456789ABCDEF");
  expect(doc).toMatchObject({
    id: "token_token-fixture-1",
    entityType: "token",
    entityId: "token-fixture-1",
    title: "Token aktivasi (5 siswa)",
    path: "/admin/tokens",
    minRole: 3,
  });
  expect(doc.searchableText).toBe("kapasitas 5 token voucher aktivasi pendaftaran kelas");
});
