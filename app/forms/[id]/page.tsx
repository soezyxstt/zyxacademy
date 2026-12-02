import type { Metadata } from "next";
import { findFullFormEntry } from "@/lib/forms/short-entry";
import { createMetadata } from "@/lib/site";
import { PublicFormViewer } from "@/components/forms/public-form-viewer";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { presentPublicForm } from "@/lib/forms/translations";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const locale = await getAppLocale();
  const t = await getTranslations("marketing");
  const entry = await findFullFormEntry(id);

  if (entry) {
    const form = presentPublicForm(entry, locale);
    return createMetadata({
      title: form.title,
      description: form.description || t("publicForm.formFor", { title: form.title }),
      path: `/forms/${id}`,
      locale,
    });
  }

  return createMetadata({
      title: t("publicForm.formTitle"),
      description: t("publicForm.formDescription"),
    path: `/forms/${id}`,
      locale,
  });
}

export default async function FullFormPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PublicFormViewer idOrSlug={id} />;
}

