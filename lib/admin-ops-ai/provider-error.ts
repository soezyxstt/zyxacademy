import { classifyProviderError } from "@/lib/ai/provider/errors";

/** Provider errors can contain response text, prompts, or tool arguments. */
export function getOpsAiProviderErrorMetadata(error: unknown) {
  let current = error;
  let status: number | undefined;
  let malformed = false;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const details = current as Record<string, unknown>;
    const code = details.statusCode ?? details.status ?? details.httpStatus;
    if (status === undefined && typeof code === "number" && Number.isInteger(code) && code >= 100 && code <= 599) {
      status = code;
    }
    if (
      typeof details.name === "string" &&
      /^(?:(?:AI_)?(?:TypeValidationError|JSONParseError)|ZodError|SyntaxError)$/.test(details.name)
    ) {
      malformed = true;
    }
    current = details.cause;
  }

  const category = malformed
    ? "malformed_response"
    : classifyProviderError(error instanceof Error || typeof error === "string" ? error : { status }).retryClassification;
  return { category, ...(status === undefined ? {} : { status }) };
}
