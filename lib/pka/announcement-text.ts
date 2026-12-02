import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pkaAnnouncements } from "@/db/schema";
import type { PkaAnnouncementText } from "@/packages/academic/pka-announcement-edit";

export async function lockPkaAnnouncementText(connection: Parameters<Parameters<typeof db.transaction>[0]>[0], id: string) {
  const [entry] = await connection.select({
    title: pkaAnnouncements.title, body: pkaAnnouncements.body, translations: pkaAnnouncements.translations,
  }).from(pkaAnnouncements).where(eq(pkaAnnouncements.id, id)).limit(1).for("update");
  return entry ?? null;
}

export function updatePkaAnnouncementText(id: string, text: PkaAnnouncementText, connection: Pick<typeof db, "update"> = db) {
  return connection.update(pkaAnnouncements).set({
    title: text.title, body: text.body, translations: text.translations,
  }).where(eq(pkaAnnouncements.id, id));
}
