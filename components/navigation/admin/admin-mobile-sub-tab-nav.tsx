"use client";

import { useMemo, type ElementType } from "react";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  LineChart,
  Calculator,
  Cpu,
  Flag,
  Globe,
  GraduationCap,
  KeyRound,
  UserCog,
  Users,
} from "lucide-react";
import { ADMIN_COURSE_NAV_ICONS } from "./admin-course-nav-icons";
import { TabNav, type TabNavItem } from "@/components/ui/tabs";
import { useMobileChrome } from "@/components/navigation/mobile-chrome-context";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { useTranslations } from "@/lib/i18n/client";
import {
  buildAdminCourseSubTabs,
  decodePathnameSegments,
  buildAdminOpsSubTabs,
  buildAdminPeopleSubTabs,
  getAdminSubTabContext,
  isAdminSubTabActive,
  parseAdminCourseSlugFromPathname,
} from "./admin-nav-model";

const ADMIN_SUB_TAB_ICONS: Record<string, ElementType> = {
  // Course destinations
  ...ADMIN_COURSE_NAV_ICONS,
  // People sub-tabs
  users: UserCog,
  groups: Users,
  tokens: KeyRound,
  pricing: Calculator,
  notifications: Bell,
  // Ops sub-tabs
  monitor: Activity,
  tutor: GraduationCap,
  zyra: LineChart,
  usage: BarChart3,
  web: Globe,
  models: Cpu,
  flags: Flag,
  keys: KeyRound,
};

export function AdminMobileSubTabNav({ pathnameOverride }: { pathnameOverride?: string } = {}) {
  const actualPathname = usePathname();
  const pathname = pathnameOverride ?? actualPathname;
  const viewportMode = useViewportMode();
  const { hideBottomNav } = useMobileChrome();

  const tNav = useTranslations("admin.navigation");
  const tMobile = useTranslations("admin.mobile");
  const tTabs = useTranslations("admin.mobile.tabs");

  const context = getAdminSubTabContext(pathname);
  const courseSlug = parseAdminCourseSlugFromPathname(pathname);

  const { tabs, label } = useMemo<{
    tabs: TabNavItem[];
    label: string;
  }>(() => {
    const mapWithIcons = <T extends { id: string; href: string; label: string; exact?: boolean }>(
      descriptors: T[]
    ): TabNavItem[] =>
      descriptors.map((tab) => {
        const Icon = ADMIN_SUB_TAB_ICONS[tab.id];
        return {
          href: tab.href,
          label: tab.label,
          icon: Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : undefined,
          active: isAdminSubTabActive(tab, pathname),
          ariaCurrent: decodePathnameSegments(tab.href) === decodePathnameSegments(pathname) ? ("page" as const) : ("true" as const),
        };
      });

    if (context === "course" && courseSlug) {
      const base = `/admin/courses/${encodeURIComponent(courseSlug)}`;
      const descriptors = [
        {
          id: "overview" as const,
          href: base,
          label: tNav("courseSectionSummary"),
          exact: true,
        },
        ...buildAdminCourseSubTabs({
          slug: courseSlug,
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
        }),
      ];
      return {
        label: tMobile("courseTabsLabel"),
        tabs: mapWithIcons(descriptors),
      };
    }

    if (context === "people") {
      const descriptors = buildAdminPeopleSubTabs({
        users: tTabs("users"),
        groups: tTabs("groups"),
        tokens: tTabs("tokens"),
        pricing: tTabs("pricing"),
        notifications: tTabs("notif"),
      });
      return {
        label: tMobile("peopleTabsLabel"),
        tabs: mapWithIcons(descriptors),
      };
    }

    if (context === "ops") {
      const descriptors = buildAdminOpsSubTabs({
        web: tTabs("web"),
        monitor: tTabs("monitor"),
        zyra: tTabs("zyra"),
        usage: tTabs("usage"),
        tutor: tTabs("tutor"),
        models: tTabs("models"),
        keys: tTabs("keys"),
      });
      return {
        label: tMobile("opsTabsLabel"),
        tabs: mapWithIcons(descriptors),
      };
    }

    return { tabs: [], label: "" };
  }, [context, courseSlug, pathname, tMobile, tNav, tTabs]);

  if (
    viewportMode === "desktop" ||
    hideBottomNav ||
    !context ||
    tabs.length === 0
  ) {
    return null;
  }

  return (
    <TabNav
      tabs={tabs}
      label={label}
      variant="page"
      flush={true}
      primaryMobileNav
      className="mx-0 w-full px-1 md:hidden"
    />
  );
}
