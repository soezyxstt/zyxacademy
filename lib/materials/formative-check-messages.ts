import { normalizeLocale } from "@/lib/i18n/locale";
import { getAppLocale } from "@/lib/i18n/server";
import type { FormativeCheckResolution } from "./formative-check-server";

export async function getFormativeCheckLocale(request: Request) {
  // Proxy strips this header from external requests. The native adapter sets it
  // on its internal request, whose headers are separate from Next's request context.
  return normalizeLocale(request.headers.get("x-app-locale")) ?? await getAppLocale();
}

type ResolutionCode = Extract<FormativeCheckResolution, { ok: false }>["code"];

export const formativeCheckResolutionErrors = {
  ARTICLE_NOT_FOUND: { status: 404, message: "articleNotFound" },
  VERSION_MISMATCH: { status: 409, message: "versionMismatch" },
  SECTION_NOT_FOUND: { status: 404, message: "sectionNotFound" },
  BLOCK_NOT_FOUND: { status: 404, message: "blockNotFound" },
  BLOCK_NOT_FORMATIVE: { status: 422, message: "blockNotFormative" },
  PAYLOAD_INVALID: { status: 422, message: "payloadInvalid" },
} as const satisfies Record<ResolutionCode, { status: number; message: string }>;
