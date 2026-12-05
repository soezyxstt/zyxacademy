import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { relational } from "@/db/relational";
import { bookings, groupMembers } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { readBoundedMultipart } from "@/lib/bounded-multipart";
import { matchesScheduleFile } from "@/lib/native/schedule/resource-file";
import { INVALID_OBJECT_KEY } from "@/lib/storage/keys";
import { scheduleUploadMime, uploadScheduleAttachment } from "@/lib/schedule/attachment-upload";
import { scheduleFilePolicy } from "@/packages/native-parity/schedule/resources";

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const user = session.user;

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > scheduleFilePolicy.maxBytes + 64 * 1024) {
    return NextResponse.json(
      { error: "Ukuran berkas melebihi batas 10MB." },
      { status: 413 }
    );
  }

  const parsed = await readBoundedMultipart(req, scheduleFilePolicy.maxBytes + 64 * 1024);
  if (parsed.status === "size") {
    return NextResponse.json(
      { error: "Ukuran berkas melebihi batas 10MB." },
      { status: 413 }
    );
  }
  if (parsed.status !== "parsed") {
    return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
  }
  const formData = parsed.form;

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Berkas tidak ditemukan." }, { status: 400 });
  }

  const folderRaw = formData.get("folder");
  const folder = typeof folderRaw === "string" ? folderRaw.trim() : "";
  const segments = folder.split("/").filter(Boolean);
  if (
    segments.length !== 3 ||
    segments[0] !== "schedules" ||
    (segments[2] !== "materials" && segments[2] !== "notes")
  ) {
    return NextResponse.json({ error: "Folder tujuan tidak valid." }, { status: 400 });
  }

  const bookingId = segments[1];
  const kind = segments[2] === "materials" ? "pre_session" : "post_session";

  const booking = await relational(db).query.bookings.findFirst({
    where: eq(bookings.id, bookingId),
    columns: { groupId: true },
    with: { slot: { columns: { tutorId: true } } },
  });

  if (!booking) {
    return NextResponse.json(
      { error: "Jadwal tutorial tidak ditemukan." },
      { status: 404 }
    );
  }

  const isAssignedTutor = booking.slot?.tutorId === user.id;

  if (kind === "pre_session") {
    const membership = await relational(db).query.groupMembers.findFirst({
      where: and(
        eq(groupMembers.groupId, booking.groupId),
        eq(groupMembers.userId, user.id)
      ),
    });

    if (!membership && !isAssignedTutor) {
      return NextResponse.json(
        { error: "Anda tidak berwenang mengunggah berkas untuk sesi ini." },
        { status: 403 }
      );
    }
  } else if (!isAssignedTutor) {
    return NextResponse.json(
      { error: "Hanya tutor pengampu yang dapat mengunggah catatan sesi." },
      { status: 403 }
    );
  }

  if (file.size > scheduleFilePolicy.maxBytes) {
    return NextResponse.json({ error: "Ukuran berkas melebihi batas 10MB." }, { status: 413 });
  }
  const mime = scheduleUploadMime(file);
  if (!mime) {
    return NextResponse.json({ error: "Format berkas tidak didukung. Gunakan PDF, PNG, JPG, atau WebP." }, { status: 415 });
  }
  const headerBytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (!matchesScheduleFile(headerBytes, mime)) {
    return NextResponse.json({ error: "Format berkas tidak didukung. Gunakan PDF, PNG, JPG, atau WebP." }, { status: 415 });
  }

  try {
    const result = await uploadScheduleAttachment({ bookingId, kind, file, mime, userId: user.id });
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    if (err?.message === INVALID_OBJECT_KEY) {
      return NextResponse.json({ error: "Kunci objek tidak aman." }, { status: 400 });
    }
    console.error("Schedule attachment upload error:", err);
    return NextResponse.json(
      { error: err?.message || "Gagal mengunggah berkas." },
      { status: 500 }
    );
  }
}
