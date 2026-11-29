import { z } from "zod";
export { groupQuotaInputShape as opsTokenQuotaFields } from "@/lib/groups/quota-policy";

export const opsTokenCapacity = z.number().int().min(1).max(1000)
  .describe("Kapasitas anggota kelompok, bilangan bulat 1 sampai 1000.");

// Older tool clients send capacity as a string. Keep that input without silently
// reducing the requested group size to the former five-member limit.
export const opsTokenProposalCapacity = z.union([
  opsTokenCapacity,
  z.string().trim().regex(/^\d+$/).transform(Number).pipe(opsTokenCapacity),
]);
