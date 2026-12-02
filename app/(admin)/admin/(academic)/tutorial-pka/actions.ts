"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { pkaAnnouncements, pkaRegistrations, pkaSchedules, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { storage } from "@/lib/storage";
import { deliverPkaMessage } from "@/lib/pka/delivery";
import { lockPkaAnnouncementText, updatePkaAnnouncementText } from "@/lib/pka/announcement-text";
import { announcementRevision } from "@/lib/pka/announcement-revision";
import { pkaAnnouncementTranslationsSchema } from "@/lib/pka/announcement-validation";
import { pkaAnnouncementTranslationDraft, type PkaAnnouncementTranslations } from "@/packages/academic/pka-announcement-edit";
import { lockPkaSchedule, pkaScheduleDeliveryRequired, updatePkaSchedule } from "@/lib/pka/schedule-update";
import { createPkaAnnouncementRecord, createPkaScheduleRecord, deletePkaScheduleRecord, updatePkaAnnouncementState } from "@/lib/pka/lifecycle";
import { pkaScheduleCreationNeedsDelivery } from "@/packages/academic/pka-lifecycle";
import { isValidPkaScheduleText } from "@/packages/academic/pka-schedule-edit";

export interface PkaActionState {
  success?: boolean;
  error?: string;
  code?: "REVISION_CONFLICT" | "INVALID_TRANSLATION";
  result?: {
    recipientCount: number;
    notificationsSucceeded: number;
    emailsSucceeded: number;
    broadcasted: boolean;
  };
}

async function requireAdmin() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user || session.user.role !== "admin") {
    throw new Error("Unauthorized - admin only");
  }
  return session.user;
}

export async function createAndSendPkaAnnouncementAction(
  _prevState: PkaActionState,
  formData: FormData,
): Promise<PkaActionState> {
  try {
    const admin = await requireAdmin();

    const title = formData.get("title")?.toString().trim() ?? "";
    const body = formData.get("body")?.toString().trim() ?? "";
    const translations = pkaAnnouncementTranslationsSchema.safeParse(pkaAnnouncementTranslationDraft(
      formData.get("titleEn")?.toString() ?? "", formData.get("bodyEn")?.toString() ?? "",
    ));

    if (!title || !body) {
      return { error: "Judul dan pesan wajib diisi." };
    }
    if (!translations.success) return { error: "Periksa terjemahan pengumuman.", code: "INVALID_TRANSLATION" };

    const announcementId = randomUUID();
    await createPkaAnnouncementRecord(db, {
      id: announcementId,
      title,
      body,
      translations: translations.data,
      createdBy: admin.id,
    });

    const { recipientCount, notificationsSucceeded, emailsSucceeded } = await deliverPkaMessage({
      kind: "announcement", title, body, translations: translations.data,
    });
    await db.update(pkaAnnouncements).set({ sentAt: new Date(), recipientCount }).where(eq(pkaAnnouncements.id, announcementId));

    return { success: true, result: { recipientCount, notificationsSucceeded, emailsSucceeded, broadcasted: true } };
  } catch (err) {
    console.error("[createAndSendPkaAnnouncementAction]", err);
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

export interface PkaAnnouncementRow {
  id: string;
  title: string;
  body: string;
  translations: PkaAnnouncementTranslations | null;
  revision: string;
  sentAt: Date | null;
  recipientCount: number | null;
  isArchived: boolean;
  isPinned: boolean;
  createdAt: Date;
}

export async function getPkaAnnouncementsAction(): Promise<PkaAnnouncementRow[]> {
  await requireAdmin();

  const rows = await db
    .select({
      id: pkaAnnouncements.id,
      title: pkaAnnouncements.title,
      body: pkaAnnouncements.body,
      translations: pkaAnnouncements.translations,
      sentAt: pkaAnnouncements.sentAt,
      recipientCount: pkaAnnouncements.recipientCount,
      isArchived: pkaAnnouncements.isArchived,
      isPinned: pkaAnnouncements.isPinned,
      createdAt: pkaAnnouncements.createdAt,
    })
    .from(pkaAnnouncements)
    .orderBy(desc(pkaAnnouncements.createdAt));
  return rows.map(row => ({ ...row, revision: announcementRevision(row.id, row).revision }));
}

export async function archivePkaAnnouncementAction(
  announcementId: string,
  archive: boolean,
): Promise<PkaActionState> {
  try {
    await requireAdmin();

    await updatePkaAnnouncementState(db, announcementId, "archived", archive);

    return { success: true };
  } catch (err) {
    console.error("[archivePkaAnnouncementAction]", err);
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

export async function togglePinPkaAnnouncementAction(
  announcementId: string,
  pin: boolean,
): Promise<PkaActionState> {
  try {
    await requireAdmin();

    await updatePkaAnnouncementState(db, announcementId, "pinned", pin);

    return { success: true };
  } catch (err) {
    console.error("[togglePinPkaAnnouncementAction]", err);
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

export async function editPkaAnnouncementAction(
  announcementId: string,
  title: string,
  body: string,
  translations?: PkaAnnouncementTranslations | null,
  expectedRevision?: string,
): Promise<PkaActionState> {
  try {
    await requireAdmin();

    const english = pkaAnnouncementTranslationsSchema.safeParse(translations);
    if (!english.success) return { error: "Periksa terjemahan pengumuman.", code: "INVALID_TRANSLATION" };
    const revisionMatches = await db.transaction(async tx => {
      const current = await lockPkaAnnouncementText(tx, announcementId);
      if (!current || (expectedRevision !== undefined && expectedRevision !== announcementRevision(announcementId, current).revision)) return false;
      await updatePkaAnnouncementText(announcementId, { title, body, translations: english.data }, tx);
      return true;
    });
    if (!revisionMatches) return { error: "Pengumuman sudah berubah.", code: "REVISION_CONFLICT" };
    revalidatePath("/courses/tutorial-pka");
    return { success: true };
  } catch (err) {
    console.error("[editPkaAnnouncementAction]", err);
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

// ─── SCHEDULES ──────────────────────────────────────────────────────────────

/**
 * `sessionAt` must arrive as a full ISO string (with timezone) produced on the
 * client; parsing a bare `datetime-local` value here would use the server's
 * timezone and shift the stored session time in production.
 */
function parseScheduleForm(formData: FormData): { title: string; meetLink: string | null; sessionAt: Date } | { error: string } {
  const title = formData.get("title")?.toString().trim() ?? "";
  const meetLink = formData.get("meetLink")?.toString().trim() || null;
  const sessionAtRaw = formData.get("sessionAt")?.toString().trim() ?? "";

  if (!title || !sessionAtRaw) {
    return { error: "Judul dan jadwal wajib diisi." };
  }
  if (!isValidPkaScheduleText(title)) {
    return { error: "Periksa karakter pada judul sesi." };
  }

  const sessionAt = new Date(sessionAtRaw);
  if (Number.isNaN(sessionAt.getTime())) {
    return { error: "Jadwal sesi tidak valid." };
  }

  if (meetLink && (!isValidPkaScheduleText(meetLink) || !/^https:\/\//.test(meetLink))) {
    return { error: "Link Meet harus diawali https://." };
  }

  return { title, meetLink, sessionAt };
}

export async function createPkaScheduleAction(
  _prevState: PkaActionState,
  formData: FormData,
): Promise<PkaActionState> {
  try {
    const admin = await requireAdmin();

    const parsed = parseScheduleForm(formData);
    if ("error" in parsed) return { error: parsed.error };
    const { title, meetLink, sessionAt } = parsed;

    const scheduleId = randomUUID();
    await createPkaScheduleRecord(db, {
      id: scheduleId,
      title,
      meetLink,
      sessionAt,
      createdBy: admin.id,
    });

    // Broadcast only for upcoming sessions; backfilling a past session stays silent.
    const isUpcoming = pkaScheduleCreationNeedsDelivery(sessionAt);
    if (!isUpcoming) {
      return {
        success: true,
        result: { recipientCount: 0, notificationsSucceeded: 0, emailsSucceeded: 0, broadcasted: false },
      };
    }

    const { recipientCount, notificationsSucceeded, emailsSucceeded } = await deliverPkaMessage({
      kind: "schedule-create", title, sessionAt, meetLink,
    });
    await db.update(pkaSchedules).set({ sentAt: new Date(), recipientCount }).where(eq(pkaSchedules.id, scheduleId));
    return { success: true, result: { recipientCount, notificationsSucceeded, emailsSucceeded, broadcasted: true } };
  } catch (err) {
    console.error("[createPkaScheduleAction]", err);
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

export async function updatePkaScheduleAction(
  scheduleId: string,
  formData: FormData,
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireAdmin();

    const parsed = parseScheduleForm(formData);
    if ("error" in parsed) return { success: false, error: parsed.error };
    const { title, meetLink, sessionAt } = parsed;

    const fields = { title, meetLink, sessionAt };
    const existing = await db.transaction(async (tx) => {
      const schedule = await lockPkaSchedule(tx, scheduleId);
      if (!schedule) return null;
      await updatePkaSchedule(tx, schedule, fields);
      return schedule;
    });
    if (!existing) return { success: false, error: "Jadwal tidak ditemukan." };

    if (pkaScheduleDeliveryRequired(existing, fields)) {
      await deliverPkaMessage({ kind: "schedule-update", title, sessionAt, meetLink });
    }

    return { success: true };
  } catch (err) {
    console.error("[updatePkaScheduleAction]", err);
    return { success: false, error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

export async function deletePkaScheduleAction(scheduleId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireAdmin();
    await deletePkaScheduleRecord(db, scheduleId);
    return { success: true };
  } catch (err) {
    console.error("[deletePkaScheduleAction]", err);
    return { success: false, error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

export interface PkaScheduleRow {
  id: string;
  title: string;
  meetLink: string | null;
  sessionAt: Date;
  sentAt: Date | null;
  recipientCount: number | null;
  createdAt: Date;
}

export async function getPkaSchedulesAction(): Promise<PkaScheduleRow[]> {
  await requireAdmin();

  return db
    .select({
      id: pkaSchedules.id,
      title: pkaSchedules.title,
      meetLink: pkaSchedules.meetLink,
      sessionAt: pkaSchedules.sessionAt,
      sentAt: pkaSchedules.sentAt,
      recipientCount: pkaSchedules.recipientCount,
      createdAt: pkaSchedules.createdAt,
    })
    .from(pkaSchedules)
    .orderBy(desc(pkaSchedules.sessionAt));
}

// ─── REGISTRATIONS ──────────────────────────────────────────────────────────

export interface PkaRegistrationRow {
  id: string;
  fullName: string;
  faculty: string;
  email: string;
  instagramUsername: string;
  proofUrl: string;
  receiveAnnouncements: boolean;
  accountName: string | null;
  accountEmail: string | null;
  createdAt: Date;
}

export async function getPkaRegistrationsAction(): Promise<PkaRegistrationRow[]> {
  await requireAdmin();

  const rows = await db
    .select({
      id: pkaRegistrations.id,
      fullName: pkaRegistrations.fullName,
      faculty: pkaRegistrations.faculty,
      email: pkaRegistrations.email,
      instagramUsername: pkaRegistrations.instagramUsername,
      proofKey: pkaRegistrations.proofKey,
      receiveAnnouncements: pkaRegistrations.receiveAnnouncements,
      accountName: user.name,
      accountEmail: user.email,
      createdAt: pkaRegistrations.createdAt,
    })
    .from(pkaRegistrations)
    .leftJoin(user, eq(user.id, pkaRegistrations.userId))
    .orderBy(desc(pkaRegistrations.createdAt));

  return rows.map(({ proofKey, ...r }) => ({
    ...r,
    proofUrl: storage.getUrl(proofKey),
  }));
}
