export type TryoutMode = "tryout" | "archive_review" | "archive_unavailable";

export function readTryoutSettings(input: unknown): Record<string, unknown> {
  if (typeof input === "string") {
    try { input = JSON.parse(input); } catch { return {}; }
  }
  return input !== null && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
}

/** Only persisted authoring intent, never a title or a schedule, makes a tryout an archive. */
export function readTryoutMode(input: unknown): TryoutMode {
  const settings = readTryoutSettings(input);
  if (settings.reviewOnly !== true) return "tryout";
  return settings.showDiscussion === true ? "archive_review" : "archive_unavailable";
}
