import { ArrowUpRight } from "lucide-react";
import { SectionContainer } from "@/components/layout/section-container";
import { LocalizedPublicLink } from "@/components/localized-public-link";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { getTranslations } from "@/lib/i18n/server";

type MajorItem = {
  title: string;
  description: string;
};

export async function LandingMajorSupport() {
  const t = await getTranslations("marketing");
  const items = t.raw("home.majorItems") as MajorItem[];

  return (
    <SectionContainer
      className="border-b border-border bg-muted/35"
      aria-labelledby="landing-major-heading"
    >
      <div className="grid items-start gap-(--reading-section-gap) lg:grid-cols-[0.95fr_1.05fr] lg:gap-marketing-section">
        <div className="max-w-xl">
          <SectionHeading as="h2" id="landing-major-heading" tier="secondary" className="text-foreground">
            {t("home.majorSectionTitle")}
          </SectionHeading>
          <p className="mt-3 text-body-base leading-relaxed text-muted-foreground">
            {t("home.majorSectionDescription")}
          </p>
          <Button asChild variant="marketingSecondary" size="marketing" className="mt-6 bg-background">
            <LocalizedPublicLink href="/plans">
              {t("home.majorSectionCta")}
              <ArrowUpRight className="size-4" data-icon="inline-end" aria-hidden="true" />
            </LocalizedPublicLink>
          </Button>
        </div>

        <div className="divide-y divide-border border-y border-border">
          {items.map((item) => (
            <article key={item.title} className="py-5">
              <h3 className="font-heading text-body-base font-semibold text-foreground">
                {item.title}
              </h3>
              <p className="mt-1.5 text-body-sm leading-relaxed text-muted-foreground">
                {item.description}
              </p>
            </article>
          ))}
        </div>
      </div>
    </SectionContainer>
  );
}
