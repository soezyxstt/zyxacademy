"use client";

import { usePathname } from "next/navigation";
import {
  Award,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Layers,
  Library,
  ListChecks,
  Trophy,
  Video,
  type LucideIcon,
} from "lucide-react";
import { TabNav, type TabNavItem } from "@/components/ui/tabs";
import { useTranslations } from "@/lib/i18n/client";
import {
  buildAdminCourseSectionChildren,
  decodePathnameSegments,
  isAdminSubTabActive,
  type AdminCourseSectionId,
  type AdminCourseSubTabId,
} from "@/components/navigation/admin/admin-nav-model";

const CHILD_ICONS: Partial<Record<AdminCourseSubTabId, LucideIcon>> = {
  bab: BookOpen,
  documents: FileText,
  videos: Video,
  flashcards: Layers,
  review: ClipboardCheck,
  quizzes: ListChecks,
  tryouts: ClipboardList,
  questions: Library,
  results: Award,
  analytics: BarChart3,
  leaderboard: Trophy,
};

type SectionWithChildren = Exclude<AdminCourseSectionId, "ringkasan">;

export function CourseSectionNav({
  slug,
  section,
  pathnameOverride,
}: {
  slug: string;
  section: SectionWithChildren;
  pathnameOverride?: string;
}) {
  const pathname = usePathname();
  const tNav = useTranslations("admin.navigation");
  const tTabs = useTranslations("admin.mobile.tabs");
  const currentPathname = pathnameOverride ?? pathname;

  const descriptors = buildAdminCourseSectionChildren({
    slug,
    section,
    labels: {
      bab: tNav("bab"),
      documents: tNav("documents"),
      videos: tNav("videos"),
      quizzes: tNav("quizzes"),
      tryouts: tNav("tryouts"),
      questions: tNav("questions"),
      flashcards: tNav("flashcards"),
      results: tNav("results"),
      leaderboard: tTabs("leaderboardShort"),
      analytics: tNav("analytics"),
      review: tNav("materialReview"),
      settings: tNav("settings"),
    },
  });

  const normalizedCurrent = decodePathnameSegments(currentPathname);
  const tabs: TabNavItem[] = descriptors.map((tab) => {
    const Icon = CHILD_ICONS[tab.id];
    return {
      href: tab.href,
      label: tab.label,
      icon: Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : undefined,
      active: isAdminSubTabActive(tab, currentPathname),
      ariaCurrent: decodePathnameSegments(tab.href) === normalizedCurrent ? "page" : "true",
    };
  });

  return <TabNav tabs={tabs} variant="inline" flush={false} sticky={false} />;
}
