import { notFound } from "next/navigation";
import Loading0 from "@/app/(admin)/admin/(academic)/courses/[slug]/analytics/[quizId]/loading";
import Loading1 from "@/app/(admin)/admin/(academic)/courses/[slug]/analytics/(index)/loading";
import Loading2 from "@/app/(admin)/admin/(academic)/courses/[slug]/documents/[materialId]/loading";
import Loading3 from "@/app/(admin)/admin/(academic)/courses/[slug]/documents/(index)/loading";
import Loading4 from "@/app/(admin)/admin/(academic)/courses/[slug]/flashcards/loading";
import Loading5 from "@/app/(admin)/admin/(academic)/courses/[slug]/leaderboard/loading";
import Loading6 from "@/app/(admin)/admin/(academic)/courses/[slug]/(index)/loading";
import Loading7 from "@/app/(admin)/admin/(academic)/courses/[slug]/questions/loading";
import Loading8 from "@/app/(admin)/admin/(academic)/courses/[slug]/quizzes/[id]/edit/loading";
import Loading9 from "@/app/(admin)/admin/(academic)/courses/[slug]/quizzes/(index)/loading";
import Loading10 from "@/app/(admin)/admin/(academic)/courses/[slug]/quizzes/new/loading";
import Loading11 from "@/app/(admin)/admin/(academic)/courses/[slug]/results/loading";
import Loading12 from "@/app/(admin)/admin/(academic)/courses/[slug]/review/idea/[bundleId]/loading";
import Loading13 from "@/app/(admin)/admin/(academic)/courses/[slug]/review/(index)/loading";
import Loading14 from "@/app/(admin)/admin/(academic)/courses/[slug]/review/product/[bundleId]/loading";
import Loading15 from "@/app/(admin)/admin/(academic)/courses/[slug]/settings/loading";
import Loading16 from "@/app/(admin)/admin/(academic)/courses/[slug]/tryouts/loading";
import Loading17 from "@/app/(admin)/admin/(academic)/courses/[slug]/videos/loading";
import Loading18 from "@/app/(admin)/admin/(academic)/courses/(index)/loading";
import Loading19 from "@/app/(admin)/admin/(academic)/groups/loading";
import Loading20 from "@/app/(admin)/admin/(academic)/notifications/loading";
import Loading21 from "@/app/(admin)/admin/(academic)/schedules/loading";
import Loading22 from "@/app/(admin)/admin/(academic)/tokens/loading";
import { AnnouncementsFallback as Loading23 } from "@/app/(admin)/admin/(academic)/tutorial-pka/announcements/page";
import { RegistrationsFallback as Loading24 } from "@/app/(admin)/admin/(academic)/tutorial-pka/registrations/page";
import { SchedulesFallback as Loading25 } from "@/app/(admin)/admin/(academic)/tutorial-pka/schedules/page";
import Loading26 from "@/app/(admin)/admin/(academic)/users/loading";
import { ASTInspectorFallback as Loading27 } from "@/app/(admin)/admin/(content)/ast-inspector/page";
import Loading28 from "@/app/(admin)/admin/(eval)/distractors/loading";
import Loading29 from "@/app/(admin)/admin/(eval)/jobs/loading";
import Loading30 from "@/app/(admin)/admin/(eval)/questions/loading";
import { BlogEditorLoading as Loading31 } from "@/components/admin/blog-editor-loading";
import Loading32 from "@/app/(admin)/admin/blog/(index)/loading";
import { BlogEditorLoading as Loading33 } from "@/components/admin/blog-editor-loading";
import { MediaFallback as Loading34 } from "@/app/(admin)/admin/media/page";
import Loading35 from "@/app/(admin)/admin/ops/feature-usage/loading";
import Loading36 from "@/app/(admin)/admin/ops/tutor-activity/loading";
import Loading37 from "@/app/(admin)/admin/ops/web-analytics/loading";
import { DiscountsFallback as Loading38 } from "@/app/(admin)/admin/pricing/page";
import { LinksFallback as Loading39 } from "@/app/(admin)/admin/tautan/page";
import Loading40 from "@/app/(tutor)/tutor/[courseId]/grading/loading";
import Loading41 from "@/app/(tutor)/tutor/[courseId]/live/loading";
import Loading42 from "@/app/(tutor)/tutor/[courseId]/(overview)/loading";
import Loading43 from "@/app/(tutor)/tutor/[courseId]/materials/loading";
import Loading44 from "@/app/(tutor)/tutor/[courseId]/participants/loading";
import Loading45 from "@/app/(tutor)/tutor/[courseId]/quizzes/[templateId]/attempts/loading";
import Loading46 from "@/app/(tutor)/tutor/[courseId]/quizzes/[templateId]/edit/loading";
import Loading47 from "@/app/(tutor)/tutor/[courseId]/quizzes/grading/loading";
import Loading48 from "@/app/(tutor)/tutor/[courseId]/quizzes/(index)/loading";
import Loading49 from "@/app/(tutor)/tutor/[courseId]/quizzes/new/loading";
import Loading50 from "@/app/(tutor)/tutor/[courseId]/videos/loading";
import Loading51 from "@/app/(tutor)/tutor/(overview)/loading";
import Loading52 from "@/app/(tutor)/tutor/schedule/loading";
import Loading53 from "@/app/(student)/courses/(index)/loading";
import Loading54 from "@/app/(student)/courses/[id]/(index)/loading";
import Loading55 from "@/app/(student)/courses/[id]/material/(index)/loading";
import Loading56 from "@/app/(student)/courses/[id]/material/[materialId]/loading";
import Loading57 from "@/app/(student)/courses/[id]/video/loading";
import Loading58 from "@/app/(student)/courses/[id]/concept/[slug]/loading";
import Loading59 from "@/app/(student)/courses/[id]/path/loading";
import Loading60 from "@/app/(student)/courses/[id]/live/loading";
import Loading61 from "@/app/(student)/courses/[id]/quiz/(index)/loading";
import Loading62 from "@/app/(student)/courses/[id]/quiz/[quizId]/(index)/loading";
import Loading63 from "@/app/(student)/courses/[id]/quiz/[quizId]/summary/[attemptId]/loading";
import Loading64 from "@/app/(student)/courses/[id]/tryout/(index)/loading";
import Loading65 from "@/app/(student)/courses/[id]/tryout/[tryoutId]/loading";
import Loading66 from "@/app/(student)/courses/[id]/flashcard/loading";
import Loading67 from "@/app/(student)/courses/[id]/playground/loading";
import Loading68 from "@/app/(student)/courses/[id]/my-results/(index)/loading";
import Loading69 from "@/app/(student)/courses/[id]/my-results/[submissionId]/(index)/loading";
import Loading70 from "@/app/(student)/courses/[id]/my-results/[submissionId]/summary/loading";
import Loading71 from "@/app/(student)/courses/[id]/solutions/[collectionId]/loading";
import Loading72 from "@/app/(student)/courses/[id]/mastery/loading";
import Loading73 from "@/app/(student)/courses/[id]/progress/loading";
import Loading74 from "@/app/(student)/courses/[id]/leaderboard/loading";
import Loading75 from "@/app/(student)/courses/[id]/discussions/loading";
import Loading76 from "@/app/(student)/courses/tutorial-pka/(index)/loading";
import Loading77 from "@/app/(student)/courses/tutorial-pka/daftar/loading";
import Loading78 from "@/app/(student)/courses/tutorial-pka/jadwal/loading";
import Loading79 from "@/app/(student)/courses/tutorial-pka/laporan/loading";
import Loading80 from "@/app/(student)/courses/tutorial-pka/material/(index)/loading";
import Loading81 from "@/app/(student)/courses/tutorial-pka/material/[materialId]/loading";
import Loading82 from "@/app/(student)/courses/tutorial-pka/simulasi/(index)/loading";
import Loading83 from "@/app/(student)/courses/tutorial-pka/simulasi/[subject]/[stage]/loading";

export const dynamic = "force-dynamic";

const states = {
  "admin/courses/[slug]/analytics/[quizId]": Loading0,
  "admin/courses/[slug]/analytics": Loading1,
  "admin/courses/[slug]/documents/[materialId]": Loading2,
  "admin/courses/[slug]/documents": Loading3,
  "admin/courses/[slug]/flashcards": Loading4,
  "admin/courses/[slug]/leaderboard": Loading5,
  "admin/courses/[slug]": Loading6,
  "admin/courses/[slug]/questions": Loading7,
  "admin/courses/[slug]/quizzes/[id]/edit": Loading8,
  "admin/courses/[slug]/quizzes": Loading9,
  "admin/courses/[slug]/quizzes/new": Loading10,
  "admin/courses/[slug]/results": Loading11,
  "admin/courses/[slug]/review/idea/[bundleId]": Loading12,
  "admin/courses/[slug]/review": Loading13,
  "admin/courses/[slug]/review/product/[bundleId]": Loading14,
  "admin/courses/[slug]/settings": Loading15,
  "admin/courses/[slug]/tryouts": Loading16,
  "admin/courses/[slug]/videos": Loading17,
  "admin/courses": Loading18,
  "admin/groups": Loading19,
  "admin/notifications": Loading20,
  "admin/schedules": Loading21,
  "admin/tokens": Loading22,
  "admin/tutorial-pka/announcements": Loading23,
  "admin/tutorial-pka/registrations": Loading24,
  "admin/tutorial-pka/schedules": Loading25,
  "admin/users": Loading26,
  "admin/ast-inspector": Loading27,
  "admin/distractors": Loading28,
  "admin/jobs": Loading29,
  "admin/questions": Loading30,
  "admin/blog/[id]/edit": Loading31,
  "admin/blog": Loading32,
  "admin/blog/new": Loading33,
  "admin/media": Loading34,
  "admin/ops/feature-usage": Loading35,
  "admin/ops/tutor-activity": Loading36,
  "admin/ops/web-analytics": Loading37,
  "admin/pricing": Loading38,
  "admin/tautan": Loading39,
  "tutor/[courseId]/grading": Loading40,
  "tutor/[courseId]/live": Loading41,
  "tutor/[courseId]": Loading42,
  "tutor/[courseId]/materials": Loading43,
  "tutor/[courseId]/participants": Loading44,
  "tutor/[courseId]/quizzes/[templateId]/attempts": Loading45,
  "tutor/[courseId]/quizzes/[templateId]/edit": Loading46,
  "tutor/[courseId]/quizzes/grading": Loading47,
  "tutor/[courseId]/quizzes": Loading48,
  "tutor/[courseId]/quizzes/new": Loading49,
  "tutor/[courseId]/videos": Loading50,
  "tutor": Loading51,
  "tutor/schedule": Loading52,
  "courses": Loading53,
  "courses/[id]": Loading54,
  "courses/[id]/material": Loading55,
  "courses/[id]/material/[materialId]": Loading56,
  "courses/[id]/video": Loading57,
  "courses/[id]/concept/[slug]": Loading58,
  "courses/[id]/path": Loading59,
  "courses/[id]/live": Loading60,
  "courses/[id]/quiz": Loading61,
  "courses/[id]/quiz/[quizId]": Loading62,
  "courses/[id]/quiz/[quizId]/summary/[attemptId]": Loading63,
  "courses/[id]/tryout": Loading64,
  "courses/[id]/tryout/[tryoutId]": Loading65,
  "courses/[id]/flashcard": Loading66,
  "courses/[id]/playground": Loading67,
  "courses/[id]/my-results": Loading68,
  "courses/[id]/my-results/[submissionId]": Loading69,
  "courses/[id]/my-results/[submissionId]/summary": Loading70,
  "courses/[id]/solutions/[collectionId]": Loading71,
  "courses/[id]/mastery": Loading72,
  "courses/[id]/progress": Loading73,
  "courses/[id]/leaderboard": Loading74,
  "courses/[id]/discussions": Loading75,
  "courses/tutorial-pka": Loading76,
  "courses/tutorial-pka/daftar": Loading77,
  "courses/tutorial-pka/jadwal": Loading78,
  "courses/tutorial-pka/laporan": Loading79,
  "courses/tutorial-pka/material": Loading80,
  "courses/tutorial-pka/material/[materialId]": Loading81,
  "courses/tutorial-pka/simulasi": Loading82,
  "courses/tutorial-pka/simulasi/[subject]/[stage]": Loading83,
} as const;

export default async function RouteLoadingFixture({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { state } = await searchParams;
  if (!state || !Object.hasOwn(states, state)) notFound();
  const Loading = states[state as keyof typeof states];
  const isAdmin = state.startsWith("admin/");
  return <main className={isAdmin ? "min-h-screen bg-background px-4 py-8 sm:px-6 lg:px-8" : "min-h-screen bg-background"}><Loading /></main>;
}
