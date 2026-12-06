"use client";

import { PageHeader } from "@/components/page-header";

export type AdminCourseHeaderData = {
  title: string;
};

export function CourseDetailHeader({ title }: { title: string }) {
  return <PageHeader title={title} />;
}
