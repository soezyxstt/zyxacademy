"use client";

import Image from "next/image";
import { ArrowUpRight, Quote } from "lucide-react";
import { testimonialStories } from "@/lib/testimonials";
import { SectionContainer } from "@/components/layout/section-container";
import { SectionHeading } from "@/components/ui/section-heading";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/client";
import { LocalizedPublicLink } from "@/components/localized-public-link";

const orderedProofStories = [
  testimonialStories.find((story) => story.id === "agatha"),
  testimonialStories.find((story) => story.id === "yomi"),
  testimonialStories.find((story) => story.id === "florence"),
].filter((story): story is NonNullable<typeof story> => Boolean(story));

export function LandingProof() {
  const t = useTranslations("marketing");
  if (orderedProofStories.length === 0) return null;

  return (
    <SectionContainer
      className="border-b border-border bg-background"
      aria-labelledby="landing-proof-heading"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <SectionHeading id="landing-proof-heading" className="text-foreground">
            {t("home.proofTitle")}
          </SectionHeading>
          <p className="mt-3 text-body-base text-muted-foreground">
            {t("home.proofDescription")}
          </p>
        </div>
        <Button asChild variant="link" size="default" className="px-0">
          <LocalizedPublicLink href="/testimonial">
            {t("home.readStories")}
            <ArrowUpRight className="size-4" data-icon="inline-end" aria-hidden="true" />
          </LocalizedPublicLink>
        </Button>
      </div>

      <div className="mt-8 grid gap-x-8 gap-y-6 lg:grid-cols-3">
        {orderedProofStories.map((story) => (
          <figure
            key={story.id}
            className="flex flex-col border-t border-border pt-5"
          >
            <Quote className="size-5 text-[var(--zx-accent)]" aria-hidden="true" />
            <blockquote className="mt-3 flex-1 text-body-sm leading-relaxed text-foreground">
              &ldquo;{story.quote}&rdquo;
            </blockquote>
            <figcaption className="mt-5 flex items-center gap-3 border-t border-border/70 pt-4">
              <Image
                src={story.avatarSrc}
                alt={t("testimonial.studentPhoto", { name: story.name })}
                width={40}
                height={40}
                className="photo-thumb size-10 shrink-0"
              />
              <div className="min-w-0">
                <p className="font-heading text-body-sm font-semibold text-foreground">{story.name}</p>
                <p className="text-body-xs text-muted-foreground">
                  {story.program} / {story.location}
                </p>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>
    </SectionContainer>
  );
}
