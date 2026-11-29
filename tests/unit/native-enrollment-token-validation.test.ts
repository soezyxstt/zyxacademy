import { expect, test } from "bun:test";
import { validateEnrollmentTokenIssue, type EnrollmentTokenIssue } from "@/packages/academic/enrollment-token-admin";
import { GroupQuotaError } from "@/lib/groups/quota-policy";
import { handleEnrollmentTokenWrite } from "@/lib/native/academic/administration/enrollment-token-handler";
import { saveEnrollmentToken } from "../../apps/mobile-native/features/academic/administration/enrollment-token-client";
import type { AcademicTransport } from "../../apps/mobile-native/features/academic/client";

const origin = "https://example.test";
const fields: EnrollmentTokenIssue = { courseIds: ["course-1"], capacity: 2, totalQuotaSessions: 15, weeklyQuotaSessions: 15 };
type Services = Parameters<typeof handleEnrollmentTokenWrite>[3];
const viewer = { user: { id: "admin" }, session: { id: "session" } };
const services: Services = {
  session: async () => viewer,
  hasAdmin: async () => true,
  write: async () => ({ status: "saved", id: "token-1" }),
};
function request(body: EnrollmentTokenIssue, requestId: string = crypto.randomUUID()) {
  return new Request(origin + "/api/native/academic/administration/tokens", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": requestId },
    body: JSON.stringify(body),
  });
}

test("native quota validation accepts zero and custom counts, but rejects a leftover weekly preset", () => {
  for (const total of [0, 5, 10, 37, 100000]) {
    expect(validateEnrollmentTokenIssue({ ...fields, totalQuotaSessions: total, weeklyQuotaSessions: total })).toBeUndefined();
    expect(validateEnrollmentTokenIssue({ ...fields, totalQuotaSessions: total, weeklyQuotaSessions: 0 })).toBeUndefined();
  }
  for (const total of [0, 5, 10]) {
    expect(validateEnrollmentTokenIssue({ ...fields, totalQuotaSessions: total })).toBe("Batas sesi per minggu tidak boleh melebihi total kuota.");
  }
  for (const invalid of [-1, 1.5, 100001, Infinity, NaN]) {
    expect(validateEnrollmentTokenIssue({ ...fields, totalQuotaSessions: invalid })).toBeDefined();
    expect(validateEnrollmentTokenIssue({ ...fields, weeklyQuotaSessions: invalid })).toBeDefined();
  }
});

test("native handler rejects invalid quota before invoking the write service", async () => {
  let writes = 0;
  for (const input of [
    { ...fields, totalQuotaSessions: 0 },
    { ...fields, totalQuotaSessions: 5 },
    { ...fields, totalQuotaSessions: 100001 },
    { ...fields, weeklyQuotaSessions: 100001 },
  ]) {
    const result = await handleEnrollmentTokenWrite(request(input), ["tokens"], origin, {
      ...services, write: async () => { writes++; return { status: "saved", id: "unexpected" }; },
    });
    expect(result.status).toBe(422);
    expect(await result.json()).toEqual({ error: "INVALID_TOKEN" });
  }
  expect(writes).toBe(0);
});

test("typed quota errors remain correctable validation failures, not uncertain saves", async () => {
  for (const code of ["INVALID_QUOTA", "INVALID_WEEKLY_QUOTA", "CUSTOM_QUOTA_REQUIRED", "INVALID_PACKAGE_TYPE"] as const) {
    const result = await handleEnrollmentTokenWrite(request(fields), ["tokens"], origin, {
      ...services, write: async () => { throw new GroupQuotaError(code); },
    });
    expect(result.status).toBe(400);
    expect(await result.json()).toEqual({ error: code });
  }
});

test("native client can correct a rejected weekly quota and submit a new request", async () => {
  let writes = 0;
  const transport: AcademicTransport = {
    accountId: viewer.user.id, origin, locale: "id",
    get: async () => Response.json({}, { status: 404 }),
    command: async (_path, command) => handleEnrollmentTokenWrite(request(command.body as EnrollmentTokenIssue, command.requestId), ["tokens"], origin, {
      ...services, write: async () => { writes++; return { status: "saved", id: "saved-token" }; },
    }),
  };
  const signal = new AbortController().signal;
  const invalid = await saveEnrollmentToken(transport, { type: "issue", fields: { ...fields, totalQuotaSessions: 5 } }, crypto.randomUUID(), signal);
  expect(invalid.status).toBe("error");
  expect(writes).toBe(0);
  const corrected = await saveEnrollmentToken(transport, { type: "issue", fields: { ...fields, totalQuotaSessions: 5, weeklyQuotaSessions: 5 } }, crypto.randomUUID(), signal);
  expect(corrected).toEqual({ status: "saved", id: "saved-token" });
  expect(writes).toBe(1);
});

test("native client explains a quota error from the service and keeps unknown server failures uncertain", async () => {
  let failure: Error = new GroupQuotaError("INVALID_WEEKLY_QUOTA");
  const transport: AcademicTransport = {
    accountId: viewer.user.id, origin, locale: "id",
    get: async () => Response.json({}, { status: 404 }),
    command: async (_path, command) => handleEnrollmentTokenWrite(request(command.body as EnrollmentTokenIssue, command.requestId), ["tokens"], origin, {
      ...services, write: async () => { throw failure; },
    }),
  };
  const signal = new AbortController().signal;
  expect(await saveEnrollmentToken(transport, { type: "issue", fields }, crypto.randomUUID(), signal)).toEqual({
    status: "error", message: "Batas sesi per minggu tidak boleh melebihi total kuota.",
  });
  failure = new Error("Unexpected database failure");
  expect(await saveEnrollmentToken(transport, { type: "issue", fields }, crypto.randomUUID(), signal)).toEqual({ status: "uncertain" });
});
