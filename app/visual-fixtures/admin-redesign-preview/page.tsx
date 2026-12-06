"use client";

import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CommandMenuProvider } from "@/components/command-menu";
import { StudentExperienceProvider, type StudentExperienceAdapter } from "@/components/student-experience-provider";
import { ApplicationShell } from "@/components/application-shell";
import { ApplicationPage } from "@/components/application-page";
import { AdminSidebar } from "@/components/admin-sidebar";
import { AdminMobileSubTabNav, AdminMobileTopNav } from "@/components/navigation/admin";
import { CourseDocumentsClient } from "@/app/(student)/courses/[id]/material/course-documents-client";
import { AdminHomeDesktop } from "@/features/admin-home/ui/desktop/admin-home-desktop";
import type { AdminHomeViewProps } from "@/features/admin-home/model/types";
import type { CourseMaterial } from "@/lib/student-course-fixtures";
import type { DocumentChapter } from "@/lib/document-order";

const COURSE_ID = "ma1101";
const COURSE_TITLE = "Matematika I";
const COURSE_PATH = "/admin/courses/ma1101/documents";

const CHAPTERS: DocumentChapter[] = [
  { id: "bab-1", title: "Bilangan Real dan Fungsi", orderIndex: 1 },
  { id: "bab-7", title: "Integral", orderIndex: 7 },
];

const MATERIALS: CourseMaterial[] = [
  {
    id: "ma1101-bab-1-artikel",
    courseId: COURSE_ID,
    title: "Bab 1: Bilangan real dan fungsi",
    kind: "article",
    docCategory: "materi",
    source: "canonical-article",
    chapterId: "bab-1",
    completed: false,
  },
  {
    id: "ma1101-bab-1-diktat",
    courseId: COURSE_ID,
    title: "Diktat Bab 1: Bilangan Real dan Fungsi",
    kind: "article",
    docCategory: "diktat",
    source: "canonical-diktat",
    chapterId: "bab-1",
    completed: false,
  },
  {
    id: "ma1101-bab-1-slides",
    courseId: COURSE_ID,
    title: "Slides Bab 1: Pengantar Bilangan Real",
    kind: "pdf",
    source: "legacy-pdf",
    chapterId: "bab-1",
    url: "https://example.com/ma1101-slides-bab-1.pdf",
    completed: false,
  },
  {
    id: "ma1101-bab-7-artikel",
    courseId: COURSE_ID,
    title: "Bab 7: Integral tentu dan sifatnya",
    kind: "article",
    docCategory: "materi",
    source: "canonical-article",
    chapterId: "bab-7",
    completed: false,
  },
  {
    id: "ma1101-bab-7-handbook",
    courseId: COURSE_ID,
    title: "Handbook Bab 7: Teknik Pengintegralan",
    kind: "article",
    docCategory: "diktat",
    source: "canonical-diktat",
    chapterId: "bab-7",
    completed: false,
  },
  {
    id: "ma1101-bab-7-latihan",
    courseId: COURSE_ID,
    title: "Latihan Soal Bab 7: Integral",
    kind: "pdf",
    docCategory: "soal",
    source: "legacy-pdf",
    chapterId: "bab-7",
    url: "https://example.com/ma1101-latihan-bab-7.pdf",
    completed: false,
  },
];

const ADMIN_HOME: AdminHomeViewProps = {
  failedJobs: 0,
  categories: [
    {
      name: "Akademik",
      items: [
        { title: "Mata Kuliah", iconKey: "courses", iconColor: "text-primary", href: "/admin/courses", stat: "12 mata kuliah aktif" },
        { title: "Jadwal Umum", iconKey: "schedules", iconColor: "text-primary", href: "/admin/schedules", stat: "3 jadwal minggu ini" },
        { title: "Bank Soal", iconKey: "bank-soal", iconColor: "text-primary", href: "/admin/questions", stat: "48 soal menunggu review" },
        { title: "Diskusi dan laporan", iconKey: "discussions", iconColor: "text-primary", href: "/admin/discussions", stat: null },
        { title: "Meet", iconKey: "meet", iconColor: "text-primary", href: "/admin/meet", stat: null },
      ],
    },
    {
      name: "Publikasi dan konten",
      items: [
        { title: "Blog", iconKey: "blog", iconColor: "text-primary", href: "/admin/blog", stat: "26 artikel terbit" },
        { title: "Form Studio", iconKey: "forms", iconColor: "text-primary", href: "/admin/forms", stat: null },
        { title: "Pustaka Media", iconKey: "media", iconColor: "text-primary", href: "/admin/media", stat: null },
        { title: "Tautan Publik", iconKey: "tautan", iconColor: "text-primary", href: "/admin/tautan", stat: null },
      ],
    },
    {
      name: "Sistem",
      items: [
        { title: "Model AI", iconKey: "ai-models", iconColor: "text-primary", href: "/admin/ops/models", stat: "4 model aktif" },
        { title: "API Keys", iconKey: "api-keys", iconColor: "text-primary", href: "/admin/ops/keys", stat: null },
        { title: "Monitor Ops", iconKey: "ops-monitor", iconColor: "text-primary", href: "/admin/ops", stat: "Antrean sinkronisasi 12" },
        { title: "Notifikasi", iconKey: "notifications", iconColor: "text-primary", href: "/admin/notifications", stat: null },
      ],
    },
  ],
};

type PreviewView = "course-documents" | "admin-home";

function AdminRedesignPreviewContent() {
  const searchParams = useSearchParams();
  const view: PreviewView = searchParams.get("view") === "admin-home" ? "admin-home" : "course-documents";
  const collapsed = searchParams.get("collapsed") === "1";
  const pathname = view === "admin-home" ? "/admin" : COURSE_PATH;

  const queryClient = useMemo(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }), []);

  const experience = useMemo<StudentExperienceAdapter>(
    () => ({
      mode: "demo",
      pathname,
      href: (path: string) => path,
      account: { name: "Admin Demo", email: "admin.demo@example.com" },
      courseHref: (id) => `/courses/${id}`,
      route: (v) => `/${v}`,
      baseline: [],
      selectedCourseId: view === "course-documents" ? COURSE_ID : null,
      overlay: null,
      ready: true,
    }),
    [pathname, view]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <CommandMenuProvider>
        <StudentExperienceProvider value={experience}>
          <ApplicationShell
            showOrnaments={false}
            desktopSidebar={<AdminSidebar pathnameOverride={pathname} defaultCollapsed={collapsed} />}
            mobileTopNav={<AdminMobileTopNav pathnameOverride={pathname} />}
          >
            {view === "course-documents" ? <AdminMobileSubTabNav pathnameOverride={COURSE_PATH} /> : null}
            <ApplicationPage maxWidth="7xl" className="pb-10">
              {view === "admin-home" ? (
                <AdminHomeDesktop failedJobs={ADMIN_HOME.failedJobs} categories={ADMIN_HOME.categories} />
              ) : (
                <CourseDocumentsClient
                  courseId={COURSE_ID}
                  courseSlug={COURSE_ID}
                  courseTitle={COURSE_TITLE}
                  materials={MATERIALS}
                  chapters={CHAPTERS}
                  isAdmin={true}
                />
              )}
            </ApplicationPage>
          </ApplicationShell>
        </StudentExperienceProvider>
      </CommandMenuProvider>
    </QueryClientProvider>
  );
}

export default function AdminRedesignPreviewFixturePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <AdminRedesignPreviewContent />
    </Suspense>
  );
}
