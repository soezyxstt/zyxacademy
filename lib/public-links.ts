import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { importantLinks } from "@/db/schema";
import type { PublicLink } from "@/packages/public-links/directory";
import { presentPublicLink } from "@/lib/link-translations";
import type { Locale } from "@/lib/i18n/locale";

export async function listPublicLinks(locale: Locale = "id"): Promise<PublicLink[]> {
  const links = await db
    .select({
      id: importantLinks.id,
      title: importantLinks.title,
      url: importantLinks.url,
      description: importantLinks.description,
      translations: importantLinks.translations,
      icon: importantLinks.icon,
      category: importantLinks.category,
      color: importantLinks.color,
    })
    .from(importantLinks)
    .where(
      and(
        eq(importantLinks.isActive, true),
        isNull(importantLinks.deletedAt)
      )
    )
    .orderBy(asc(importantLinks.sortOrder), asc(importantLinks.createdAt));
  return links.map(row => presentPublicLink(row, locale));
}
