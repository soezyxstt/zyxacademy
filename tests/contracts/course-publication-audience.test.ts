import { expect, mock, test } from "bun:test";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";

test("publication resolves canonical and legacy identifiers and merges only live learner enrollments", async () => {
  const { client, testDb } = await createPostgresTestDb();
  mock.module("@/db", () => ({ db: testDb }));
  const { resolveCoursePublicationAudience } = await import("@/lib/notifications/publication-audience");
  try {
    const now = new Date("2026-11-29T08:00:00Z");
    const live = new Date("2026-11-30T08:00:00Z");
    const keys = ["dual", "legacy-only", "canonical-only", "completed", "expired", "pending", "suspended", "old-account"];
    await testDb.insert(schema.user).values(keys.map(id => ({ id, name: id, email: id + "@example.test" })));
    await testDb.insert(schema.pengguna).values(keys.filter(id => id !== "old-account").map(id => ({ id, status: id === "suspended" ? "suspended" as const : "active" as const })));
    await testDb.insert(schema.courses).values([{ id: "legacy", title: "Legacy name", category: "Matematika" }, { id: "legacy-alone", title: "Legacy only", category: "Matematika" }]);
    await testDb.insert(schema.mataKuliah).values([
      { id: "canonical", legacyCourseId: "legacy", title: "Canonical name", code: "CAN", status: "active" },
      { id: "canonical-alone", title: "Canonical only", code: "ISO", status: "active" },
    ]);
    await testDb.insert(schema.enrollments).values(["dual", "legacy-only", "old-account", "expired", "suspended"].map(userId => ({
      id: "legacy-" + userId, userId, courseId: "legacy", expiresAt: userId === "expired" ? now : live,
    })));
    await testDb.insert(schema.enrollments).values({ id: "isolated-legacy", userId: "old-account", courseId: "legacy-alone", expiresAt: live });
    await testDb.insert(schema.pendaftaranMurid).values([
      { id: "can-dual", penggunaId: "dual", mataKuliahId: "canonical", status: "active" },
      { id: "can-exclusive", penggunaId: "canonical-only", mataKuliahId: "canonical", status: "active" },
      { id: "can-completed", penggunaId: "completed", mataKuliahId: "canonical", status: "completed", endAt: live },
      { id: "can-expired", penggunaId: "expired", mataKuliahId: "canonical", status: "completed", endAt: now },
      { id: "can-pending", penggunaId: "pending", mataKuliahId: "canonical", status: "pending" },
      { id: "can-suspended", penggunaId: "suspended", mataKuliahId: "canonical", status: "active" },
      { id: "can-isolated", penggunaId: "canonical-only", mataKuliahId: "canonical-alone", status: "active" },
    ]);
    for (const alias of ["legacy", "canonical"]) {
      const result = await resolveCoursePublicationAudience(alias, now);
      expect(result?.id).toBe("legacy");
      expect(result?.title).toBe("Canonical name");
      expect(result?.recipientIds.sort()).toEqual(["canonical-only", "completed", "dual", "legacy-only", "old-account"]);
    }
    expect(await resolveCoursePublicationAudience("canonical-alone", now)).toEqual({ id: "canonical-alone", title: "Canonical only", recipientIds: ["canonical-only"] });
    expect(await resolveCoursePublicationAudience("legacy-alone", now)).toEqual({ id: "legacy-alone", title: "Legacy only", recipientIds: ["old-account"] });
    expect(await resolveCoursePublicationAudience("unknown", now)).toBeNull();
  } finally {
    await client.close();
  }
});
