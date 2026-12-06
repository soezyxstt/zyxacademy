import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { CourseLoadingHeader } from "@/components/admin/course-detail/course-loading-header";
import { CourseMaterialListSkeleton } from "@/components/course/course-skeletons";

export default function DocumentsLoading() {
  return <AdminLoadingStatus className="min-w-0 space-y-(--compact-gap)"><CourseLoadingHeader /><CourseMaterialListSkeleton announce={false} /></AdminLoadingStatus>;
}
