import { revisionOf } from "@/lib/admin-mcp/revision";
import type { PkaAnnouncementRevision, PkaAnnouncementText } from "@/packages/academic/pka-announcement-edit";

export function announcementRevision(id: string, { title, body, translations }: PkaAnnouncementText): PkaAnnouncementRevision {
  const text = { title, body, ...(translations ? { translations } : {}) };
  return { ...text, revision: revisionOf({ id, ...text }) };
}
