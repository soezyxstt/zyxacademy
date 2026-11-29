type Schedule = { status?: string | null; openAt?: Date | null; closeAt?: Date | null; manualStatus?: string | null };

/** Undefined leaves the stored field unchanged; null clears a date. */
export function shouldReplanAssessmentPublication(previous: Schedule | null | undefined, patch: Schedule): boolean {
  if ((patch.status ?? previous?.status) !== "published") return false;
  if (previous?.status !== "published") return true;
  return (patch.openAt !== undefined && (patch.openAt?.getTime() ?? null) !== (previous.openAt?.getTime() ?? null)) ||
    (patch.closeAt !== undefined && (patch.closeAt?.getTime() ?? null) !== (previous.closeAt?.getTime() ?? null)) ||
    (patch.manualStatus !== undefined && (patch.manualStatus ?? "scheduled") !== (previous.manualStatus ?? "scheduled"));
}
