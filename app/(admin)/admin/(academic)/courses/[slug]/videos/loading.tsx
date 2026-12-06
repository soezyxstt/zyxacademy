import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { CourseLoadingHeader } from "@/components/admin/course-detail/course-loading-header";
import { CourseVideoListSkeleton } from "@/components/course/course-skeletons";

export default function VideosLoading() {
  return <AdminLoadingStatus className="min-w-0 space-y-(--compact-gap)"><CourseLoadingHeader /><CourseVideoListSkeleton announce={false} /></AdminLoadingStatus>;
}
