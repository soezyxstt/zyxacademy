import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { CourseMaterialListSkeleton } from "@/components/course/course-skeletons";

export default function DocumentsLoading() {
  return <AdminLoadingStatus className="min-w-0 space-y-(--compact-gap)"><CourseMaterialListSkeleton announce={false} /></AdminLoadingStatus>;
}
