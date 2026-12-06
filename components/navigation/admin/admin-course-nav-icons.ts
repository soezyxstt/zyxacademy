import {
  Award,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Layers,
  LayoutDashboard,
  Library,
  ListChecks,
  Settings,
  Trophy,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { AdminCourseNavIconId } from "./admin-nav-model";

/** Consolidated icon map for admin course destinations, keyed by destination id. */
export const ADMIN_COURSE_NAV_ICONS: Record<AdminCourseNavIconId, LucideIcon> = {
  overview: LayoutDashboard,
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
  settings: Settings,
};
