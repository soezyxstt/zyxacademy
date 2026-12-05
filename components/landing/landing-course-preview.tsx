import { Button } from "@/components/ui/button";
import { ArrowUpRight } from "lucide-react";
import { LandingSubjectShowcase } from "@/components/landing/landing-subject-showcase";
import { LocalizedPublicLink } from "@/components/localized-public-link";
import { SectionContainer } from "@/components/layout/section-container";
import { SectionHeading } from "@/components/ui/section-heading";
import { getTranslations } from "@/lib/i18n/server";

export async function LandingCoursePreview() {
  const t = await getTranslations("marketing");
  return (
    <SectionContainer className="border-b border-border bg-background" aria-labelledby="courses-heading">
      <div className="max-w-2xl">
        <SectionHeading id="courses-heading" tier="secondary">
          {t("home.coursesTitle")}
        </SectionHeading>
        <p className="mt-3 max-w-prose text-body-base text-muted-foreground">
          {t("home.coursesDescription")}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-7">
          <Button asChild variant="marketingSecondary" size="marketing" className="bg-background">
            <LocalizedPublicLink href="/plans">
              {t("home.coursesCta")}
              <ArrowUpRight className="size-4" data-icon="inline-end" aria-hidden="true" />
            </LocalizedPublicLink>
          </Button>
          <Button asChild variant="link" size="default" className="px-0">
            <LocalizedPublicLink href="/demo">
              {t("home.coursesSecondaryCta")}
            </LocalizedPublicLink>
          </Button>
        </div>
      </div>

      <div className="mt-10 md:mt-12">
        <LandingSubjectShowcase />
      </div>
    </SectionContainer>
  );
}
