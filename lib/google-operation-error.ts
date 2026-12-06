function collectErrorText(
  error: unknown,
  parts: string[] = [],
  seen = new Set<unknown>(),
  depth = 0,
): string[] {
  if (depth > 5 || error == null || seen.has(error)) return parts;
  if (typeof error === "string") {
    parts.push(error);
    return parts;
  }
  if (typeof error !== "object") return parts;
  seen.add(error);
  const record = error as { message?: unknown; cause?: unknown; code?: unknown; status?: unknown; reason?: unknown };
  if (typeof record.message === "string" && record.message) parts.push(record.message);
  for (const key of ["code", "reason"] as const) {
    const value = record[key];
    if (typeof value === "string" && value) parts.push(value);
  }
  if ("cause" in record) collectErrorText(record.cause, parts, seen, depth + 1);
  return parts;
}

export function googleOperationError(error: unknown) {
  const message = collectErrorText(error).join("\n");
  if (/Missing GOOGLE_|invalid_client|invalid_grant|unauthorized_client|invalid_token/i.test(message)) return "credentials";
  if (/SERVICE_DISABLED|accessNotConfigured/i.test(message)) return "apiDisabled";
  if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient_scope|PERMISSION_DENIED|forbidden/i.test(message)) return "permission";
  return "failed";
}

export function googleErrorKey(value: unknown) {
  switch (value) {
    case "credentials": return "credentials";
    case "apiDisabled": return "apiDisabled";
    case "permission": return "permission";
    default: return "failed";
  }
}
