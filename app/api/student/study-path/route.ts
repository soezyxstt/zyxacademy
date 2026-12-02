import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { resolveCourseAccess } from "@/lib/student/course-access";
import { getOrComputeStudyPath, bucketStudyPathByDays } from "@/lib/study-path-service";
import { normalizeLocale } from "@/lib/i18n/locale";
import { getAppLocale } from "@/lib/i18n/server";

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const expectedUserId = req.headers.get("x-student-id");
  if (expectedUserId && expectedUserId !== session.user.id) return NextResponse.json({ error: "Account changed" }, { status: 409 });

  const courseId = req.nextUrl.searchParams.get("courseId");
  if (!courseId) {
    return NextResponse.json({ error: "courseId required" }, { status: 400 });
  }

  const access = await resolveCourseAccess({ courseId, userId: session.user.id });
  if (!access.hasFullContentAccess) return NextResponse.json({ error: "Akses mata kuliah tidak tersedia." }, { status: 403 });

  try {
    const locale = normalizeLocale(req.nextUrl.searchParams.get("locale")) ?? await getAppLocale();
    const steps = await getOrComputeStudyPath(session.user.id, courseId, locale);

    // Optional deadline-driven day plan: ?days=N ("I have a midterm in N days").
    const daysParam = req.nextUrl.searchParams.get("days");
    const days = daysParam ? Number.parseInt(daysParam, 10) : null;
    const dayPlan = days && Number.isFinite(days) && days > 0 ? bucketStudyPathByDays(steps, days) : null;

    return NextResponse.json({ steps, dayPlan }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err: any) {
    console.error("Error retrieving study path:", err);
    return NextResponse.json(
      { error: err.message || "Failed to retrieve study path" },
      { status: 500 }
    );
  }
}
