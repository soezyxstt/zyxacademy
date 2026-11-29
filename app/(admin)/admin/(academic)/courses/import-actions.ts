"use server";

import { assertAdmin } from "@/lib/auth/admin-guards";
import { LEGACY_AUTHORING_RETIRED_MESSAGE } from "@/lib/admin/legacy-authoring-retirement";

export type ImportMode = "create" | "upsert" | "replace";
export type AssessmentImportMode = "create" | "upsert" | "replace";

export interface ImportResult {
  success: boolean;
  error: string | null;
  friendlyExplanation?: string | null;
  logs: string[];
}

export interface AssessmentImportResult {
  success: boolean;
  error: string | null;
  friendlyExplanation?: string | null;
  logs: string[];
}

export async function importCourseBundleAction(
  _bundleJsonText: string,
  _options: {
    mode: ImportMode;
    postProcess: boolean;
    dryRun: boolean;
  },
): Promise<ImportResult> {
  await assertAdmin();
  return {
    success: false,
    error: LEGACY_AUTHORING_RETIRED_MESSAGE,
    friendlyExplanation: "Buat Source Pack dari Upload Manual, lalu review Idea Bundle dan Product Bundle di Review Materi.",
    logs: ["Legacy Learning Bundle importer retired."],
  };
}

export async function importAssessmentBundleAction(
  _bundleJsonText: string,
  _options: {
    mode: AssessmentImportMode;
    postProcess: boolean;
    dryRun: boolean;
  },
): Promise<AssessmentImportResult> {
  await assertAdmin();
  return {
    success: false,
    error: LEGACY_AUTHORING_RETIRED_MESSAGE,
    friendlyExplanation: "Gunakan Product Bundle untuk soal berbasis sumber, lalu kelola hasil terbit di Bank Soal.",
    logs: ["Legacy Assessment Bundle importer retired."],
  };
}
