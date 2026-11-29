import { z } from "zod";
import { PACKAGE_PRESETS, type PackageType } from "@/lib/group-constants";

export const MAX_GROUP_QUOTA_SESSIONS = 100000;

/** Shared input fields for MCP and Ops AI. Zero is an explicit quota. */
export const groupQuotaInputShape = {
  packageType: z.enum(["reguler_15", "intensif_30", "super_intensif_45", "custom"]).optional()
    .describe("Paket opsional. Kirim totalQuotaSessions untuk jumlah bebas, termasuk 0, 5, atau 10; paket menjadi custom bila tidak disebut. Tanpa paket dan total, gunakan reguler_15."),
  totalQuotaSessions: z.number().int().min(0).max(MAX_GROUP_QUOTA_SESSIONS).optional()
    .describe("Total sesi pertemuan, termasuk 0 untuk akses materi tanpa sesi. Wajib untuk packageType custom; angka mengganti kuota preset."),
  weeklyQuotaSessions: z.number().int().min(0).max(MAX_GROUP_QUOTA_SESSIONS).optional()
    .describe("Batas sesi per minggu, dari 0 sampai totalQuotaSessions. Jika tidak diisi, sama dengan total sesi. Nilai 0 tetap 0."),
};

export type GroupQuotaInput = {
  packageType?: PackageType;
  totalQuotaSessions?: number;
  weeklyQuotaSessions?: number;
};

export class GroupQuotaError extends Error {
  constructor(public readonly code: "INVALID_PACKAGE_TYPE" | "CUSTOM_QUOTA_REQUIRED" | "INVALID_QUOTA" | "INVALID_WEEKLY_QUOTA") {
    super(code);
  }
}

export function resolveGroupQuota(input: GroupQuotaInput) {
  const requestedPackage = input.packageType !== undefined ? input.packageType : input.totalQuotaSessions !== undefined ? "custom" : "reguler_15";
  if (typeof requestedPackage !== "string" || !Object.hasOwn(PACKAGE_PRESETS, requestedPackage)) throw new GroupQuotaError("INVALID_PACKAGE_TYPE");
  if (requestedPackage === "custom" && input.totalQuotaSessions === undefined) throw new GroupQuotaError("CUSTOM_QUOTA_REQUIRED");

  const preset = PACKAGE_PRESETS[requestedPackage];
  const totalQuotaSessions = input.totalQuotaSessions !== undefined ? input.totalQuotaSessions : preset.quota;
  const weeklyQuotaSessions = input.weeklyQuotaSessions !== undefined ? input.weeklyQuotaSessions : totalQuotaSessions;
  if (![totalQuotaSessions, weeklyQuotaSessions].every(value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_GROUP_QUOTA_SESSIONS)) {
    throw new GroupQuotaError("INVALID_QUOTA");
  }
  if (weeklyQuotaSessions > totalQuotaSessions) throw new GroupQuotaError("INVALID_WEEKLY_QUOTA");

  const packageType: PackageType = requestedPackage === "custom" || totalQuotaSessions !== preset.quota || weeklyQuotaSessions !== preset.weeklySessions
    ? "custom" : requestedPackage;
  const packageName = totalQuotaSessions === 0 ? "Tanpa Kuota Pertemuan (0 Sesi)"
    : packageType === "custom" ? `Paket Kustom (${totalQuotaSessions} Sesi)` : preset.name;
  return { packageType, packageName, totalQuotaSessions, weeklyQuotaSessions };
}

function legacyTokenPreset(total: number, weekly: number) {
  return (["reguler_15", "intensif_30", "super_intensif_45"] as const).find(packageType => {
    const preset = PACKAGE_PRESETS[packageType];
    return total === preset.quota && (weekly === preset.weeklySessions || weekly === preset.quota / 15);
  });
}

/** Older numeric forms have no package identity. Keep their existing preset labels. */
export function resolveLegacyTokenQuota(input: Omit<GroupQuotaInput, "packageType">) {
  const quota = resolveGroupQuota(input);
  const packageType = legacyTokenPreset(quota.totalQuotaSessions, quota.weeklyQuotaSessions);
  return packageType ? { ...quota, packageType, packageName: PACKAGE_PRESETS[packageType].name } : quota;
}

/** Validate at persistence without relabeling an explicit custom request. */
export function resolveEnrollmentTokenQuota(input: GroupQuotaInput) {
  const quota = resolveGroupQuota(input);
  const legacyType = legacyTokenPreset(quota.totalQuotaSessions, quota.weeklyQuotaSessions);
  return legacyType && input.packageType === legacyType
    ? { ...quota, packageType: legacyType, packageName: PACKAGE_PRESETS[legacyType].name } : quota;
}
