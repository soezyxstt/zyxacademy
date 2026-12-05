"use client";

import { LocalizedPublicLink } from "@/components/localized-public-link";
import { LocalizedAuthLink } from "@/components/localized-auth-link";
import { AnimatedOrnamentCanvas } from "@/components/animated-ornament-canvas";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { SectionContainer } from "@/components/layout/section-container";
import { MarketingHeroLoops } from "@/components/marketing-hero-loops";
import { HeroGraphCard } from "@/components/landing/demo/hero-graph-card";
import { useTranslations } from "@/lib/i18n/client";

export function LandingHero() {
  const t = useTranslations("marketing");
  return (
    <SectionContainer
      density="hero"
      className="relative overflow-hidden border-b border-border bg-landing-hero-shell"
      contentClassName="relative z-10"
      aria-labelledby="landing-hero-heading"
      backgroundContent={
        <>
          <MarketingHeroLoops id="landing-home" />
          <AnimatedOrnamentCanvas
            className="opacity-45"
            variant="orbit"
            symbolSet={["pi", "sum", "int", "inf", "sqrt", "delta"]}
            particleCount={48}
            tone="light"
            waveOpacity={0.25}
            lineOpacity={0.2}
            particleOpacity={0.35}
          />
        </>
      }
    >
      <div className="landing-stagger grid items-center gap-(--reading-section-gap) lg:grid-cols-2 lg:gap-marketing-section xl:gap-section [&>*]:[animation-delay:120ms]">
        <div className="max-w-xl text-left [&>*:nth-child(1)]:[animation-delay:0ms] [&>*:nth-child(2)]:[animation-delay:60ms] [&>*:nth-child(3)]:[animation-delay:120ms] [&>*:nth-child(4)]:[animation-delay:180ms] [&>*:nth-child(5)]:[animation-delay:240ms]">
          <SectionHeading as="h1" tier="hero" id="landing-hero-heading" className="text-foreground">
            {t("home.heroTitle")}{" "}
            <span className="font-bold italic text-primary">{t("home.heroEmphasis")}</span>
          </SectionHeading>
          <p className="mt-(--related-gap) max-w-prose text-body-base text-muted-foreground">
            {t("home.heroDescription")}
          </p>

          <div className="mt-(--section-gap) flex flex-wrap items-center gap-(--compact-gap)">
            <Button asChild variant="marketingPrimary" size="marketing">
              <LocalizedAuthLink href="/sign-up">{t("home.startFree")}</LocalizedAuthLink>
            </Button>
            <Button asChild variant="marketingSecondary" size="marketing" className="bg-background">
              <LocalizedPublicLink href="/plans">{t("home.viewPlans")}</LocalizedPublicLink>
            </Button>
            <Button asChild variant="ghost" size="marketing" className="text-foreground">
              <LocalizedPublicLink href="/demo">{t("home.tryDemo")}</LocalizedPublicLink>
            </Button>
          </div>

          <p className="mt-6 border-t border-border/80 pt-4 text-body-xs text-muted-foreground">
            {t("home.heroCoverage")}
          </p>
        </div>

        <HeroGraphCard />
      </div>
    </SectionContainer>
  );
}
