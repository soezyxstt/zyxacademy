import { SectionContainer } from "@/components/layout/section-container";
import { SectionHeading } from "@/components/ui/section-heading";
import { LandingVisible } from "@/components/landing/landing-visible";
import { MasteryPathDemoLazy } from "@/components/landing/landing-demo-path-client";
import { getTranslations } from "@/lib/i18n/server";

export async function LandingDemoPath() {
 const t = await getTranslations("marketing");
 return (
 <SectionContainer
 className="border-y border-border/80 bg-[var(--color-surface)]/45"
 aria-labelledby="landing-path-heading"
 >
 <div className="mx-auto max-w-2xl text-center">
 <SectionHeading as="h2" id="landing-path-heading" className="text-foreground">
 {t("home.pathTitle")}
 </SectionHeading>
 <p className="mt-3 text-body-base text-muted-foreground">
 {t("home.pathDescription")}
 </p>
 </div>

 <LandingVisible className="mt-12">
 <MasteryPathDemoLazy />
 </LandingVisible>
 </SectionContainer>
 );
}
