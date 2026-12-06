import { afterAll, describe, expect, it, mock } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { addCalendarDays, calendarDateToJakartaInstant, jakartaDay, normalizeDate } from "@/lib/date-utils";
import { createPostgresTestDb } from "../helpers/postgres";

const { client, testDb } = await createPostgresTestDb();
let authorized = true;
mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db: testDb }));
mock.module("next/cache", () => ({ revalidatePath: () => {} }));
// Mirror the messages thrown by assertAdmin in lib/auth/admin-guards so the
// actions preserve them through toSafeActionError instead of a fallback.
mock.module("@/lib/auth/admin-guards", () => ({
  assertAdmin: async () => {
    if (!authorized) throw new Error("Forbidden, admin role required.");
    return { user: { id: "admin" } };
  },
}));
const {
  createDiscountVoucher,
  deleteDiscountVoucher,
  getActiveDiscountVouchers,
  getDiscountVouchers,
  toggleDiscountVoucherStatus,
} = await import("@/app/(admin)/admin/pricing/actions");
afterAll(() => client.close());

const futureCalendarDate = addCalendarDays(jakartaDay(), 7);
const pastCalendarDate = addCalendarDays(jakartaDay(), -1);
const futureExpiry = calendarDateToJakartaInstant(futureCalendarDate, "23:59:59.999");
const pastExpiry = calendarDateToJakartaInstant(pastCalendarDate, "23:59:59.999");

describe("discount voucher admin actions", () => {
  it("creates a valid voucher, normalizes the code, and expires at Jakarta end of day", async () => {
    const result = await createDiscountVoucher({
      code: "  promo7  ",
      discountPercent: 25,
      maxQuota: 10,
      expiresAt: futureCalendarDate,
      description: "  Launch promo  ",
    });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      code: "PROMO7",
      discountPercent: 25,
      maxQuota: 10,
      usedQuota: 0,
      isActive: true,
      description: "Launch promo",
    });
    expect(result.data?.expiresAt.getTime()).toBe(futureExpiry.getTime());

    const [row] = await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.code, "PROMO7"));
    expect(row).toMatchObject({ discountPercent: 25, maxQuota: 10, usedQuota: 0, isActive: true });
    expect(normalizeDate(row.expiresAt).getTime()).toBe(futureExpiry.getTime());

    const active = await getActiveDiscountVouchers();
    expect(active.success).toBe(true);
    expect((active.data ?? []).find((voucher) => voucher.code === "PROMO7")).toMatchObject({ remainingQuota: 10 });
  });

  it("rejects percent values that are 0, above 100, or non-integer", async () => {
    for (const [code, discountPercent] of [["PCTZERO", 0], ["PCTOVER", 101], ["PCTFRAC", 10.5]] as const) {
      const result = await createDiscountVoucher({ code, discountPercent, maxQuota: 5, expiresAt: futureCalendarDate });
      expect(result.success).toBe(false);
      expect(result.error).toContain("bilangan bulat antara 1 dan 100");
      expect(await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.code, code))).toHaveLength(0);
    }
  });

  it("rejects quota values that are below 1 or non-integer", async () => {
    for (const [code, maxQuota] of [["QUOTAZERO", 0], ["QUOTAFRAC", 2.5]] as const) {
      const result = await createDiscountVoucher({ code, discountPercent: 10, maxQuota, expiresAt: futureCalendarDate });
      expect(result.success).toBe(false);
      expect(result.error).toContain("Kuota penggunaan minimal 1");
      expect(await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.code, code))).toHaveLength(0);
    }
  });

  it("rejects codes outside the 3 to 30 character pattern", async () => {
    const before = await testDb.select().from(schema.discountVouchers);
    for (const code of ["AB", "BAD CODE", "BAD*CODE", "A".repeat(31)]) {
      const result = await createDiscountVoucher({ code, discountPercent: 10, maxQuota: 5, expiresAt: futureCalendarDate });
      expect(result.success).toBe(false);
      expect(result.error).toContain("Kode voucher harus 3 sampai 30 karakter");
    }
    expect(await testDb.select().from(schema.discountVouchers)).toHaveLength(before.length);
  });

  it("rejects a duplicate code after normalization and keeps the original row", async () => {
    const created = await createDiscountVoucher({ code: "DUPE10", discountPercent: 10, maxQuota: 5, expiresAt: futureCalendarDate });
    expect(created.success).toBe(true);

    const duplicate = await createDiscountVoucher({ code: "  dupe10  ", discountPercent: 20, maxQuota: 9, expiresAt: futureCalendarDate });
    expect(duplicate.success).toBe(false);
    expect(duplicate.error).toContain("DUPE10");
    expect(duplicate.error).toContain("sudah digunakan");

    const rows = await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.code, "DUPE10"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ discountPercent: 10, maxQuota: 5 });
  });

  it("rejects a past Jakarta calendar expiry on create", async () => {
    const result = await createDiscountVoucher({ code: "PAST10", discountPercent: 10, maxQuota: 5, expiresAt: pastCalendarDate });
    expect(result.success).toBe(false);
    expect(result.error).toContain("masa depan");
    expect(await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.code, "PAST10"))).toHaveLength(0);
  });

  it("keeps an expired voucher out of the active list but in the admin list", async () => {
    await testDb.insert(schema.discountVouchers).values({
      id: "voucher-expired",
      code: "EXPIRED1",
      discountPercent: 50,
      maxQuota: 5,
      usedQuota: 0,
      expiresAt: pastExpiry,
      isActive: true,
    });

    const active = await getActiveDiscountVouchers();
    expect(active.success).toBe(true);
    expect((active.data ?? []).map((voucher) => voucher.code)).not.toContain("EXPIRED1");

    const all = await getDiscountVouchers();
    expect(all.success).toBe(true);
    expect((all.data ?? []).map((voucher) => voucher.code)).toContain("EXPIRED1");
  });

  it("keeps a quota exhausted voucher out of the active list while a partial quota remains", async () => {
    await testDb.insert(schema.discountVouchers).values([
      {
        id: "voucher-quota-out",
        code: "QUOTAOUT",
        discountPercent: 30,
        maxQuota: 2,
        usedQuota: 2,
        expiresAt: futureExpiry,
        isActive: true,
      },
      {
        id: "voucher-quota-part",
        code: "QUOTAPART",
        discountPercent: 5,
        maxQuota: 3,
        usedQuota: 1,
        expiresAt: futureExpiry,
        isActive: true,
      },
    ]);

    const active = await getActiveDiscountVouchers();
    expect(active.success).toBe(true);
    const codes = (active.data ?? []).map((voucher) => voucher.code);
    expect(codes).not.toContain("QUOTAOUT");
    expect((active.data ?? []).find((voucher) => voucher.code === "QUOTAPART")).toMatchObject({ remainingQuota: 2 });

    const all = await getDiscountVouchers();
    expect((all.data ?? []).find((voucher) => voucher.code === "QUOTAOUT")).toMatchObject({ maxQuota: 2, usedQuota: 2 });
  });

  it("toggles and deletes vouchers as admin", async () => {
    const created = await createDiscountVoucher({ code: "TOGGLE1", discountPercent: 15, maxQuota: 4, expiresAt: futureCalendarDate });
    expect(created.success).toBe(true);
    if (!created.data) throw new Error("Created voucher missing data");
    const createdId = created.data.id;

    expect((await toggleDiscountVoucherStatus(createdId, false)).success).toBe(true);
    expect((await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.id, createdId)))[0].isActive).toBe(false);
    expect(((await getActiveDiscountVouchers()).data ?? []).map((voucher) => voucher.code)).not.toContain("TOGGLE1");

    expect((await toggleDiscountVoucherStatus(createdId, true)).success).toBe(true);
    expect((await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.id, createdId)))[0].isActive).toBe(true);
    expect(((await getActiveDiscountVouchers()).data ?? []).map((voucher) => voucher.code)).toContain("TOGGLE1");

    expect((await deleteDiscountVoucher(createdId)).success).toBe(true);
    expect(await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.id, createdId))).toHaveLength(0);
    expect(((await getDiscountVouchers()).data ?? []).map((voucher) => voucher.code)).not.toContain("TOGGLE1");
  });

  it("rejects toggle and delete for a non-admin and leaves the row unchanged", async () => {
    await testDb.insert(schema.discountVouchers).values({
      id: "voucher-guarded",
      code: "GUARDED1",
      discountPercent: 10,
      maxQuota: 5,
      usedQuota: 0,
      expiresAt: futureExpiry,
      isActive: true,
    });

    authorized = false;
    try {
      const toggle = await toggleDiscountVoucherStatus("voucher-guarded", false);
      expect(toggle.success).toBe(false);
      expect(toggle.error).toContain("admin role required");

      const deletion = await deleteDiscountVoucher("voucher-guarded");
      expect(deletion.success).toBe(false);
      expect(deletion.error).toContain("admin role required");
    } finally {
      authorized = true;
    }

    const [row] = await testDb.select().from(schema.discountVouchers).where(eq(schema.discountVouchers.id, "voucher-guarded"));
    expect(row).toMatchObject({ code: "GUARDED1", isActive: true });
  });
});
