"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { BadgeArtwork, RankArtwork } from "./artwork";
import { rankLabels } from "@/lib/gamification/labels";
import type { Celebration } from "@/lib/gamification/celebration-contracts";

export function showCelebrationToast(input: {
  event: Celebration;
  toastId: string;
  locale: string;
  t: (key: string) => string;
}) {
  const { event, toastId, locale, t } = input;
  const label =
    event.kind === "badge"
      ? t(`profileCustomization.families.${event.family}`)
      : rankLabels[event.rank!];
  const tier = event.tier ? t(`celebration.tiers.${event.tier}`) : "";

  const lpBonus = event.kind === "badge" ? ` · +${new Intl.NumberFormat(locale).format(event.lp ?? 0)} LP` : "";
  const detailLine = `${label}${tier ? ` · ${tier}` : ""}${lpBonus}`;
  toast.custom(
    (id) => (
      <div
        className="flex w-full max-w-sm items-center gap-3 rounded-xl border bg-card p-3 text-foreground shadow-lg"
        role="status"
      >
        {event.kind === "badge" && event.family && event.tier ? (
          <BadgeArtwork family={event.family} tier={event.tier} size={56} />
        ) : event.rank ? (
          <RankArtwork rank={event.rank} size={56} />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-semibold">
            {t(event.kind === "badge" ? "celebration.badgeUnlocked" : "celebration.rankPromoted")}
          </p>
          <p className="text-body-sm">
            {detailLine}
          </p>
          <Button asChild size="sm" variant="link" className="h-auto p-0">
            <Link href="/achievements" prefetch={false} onClick={() => toast.dismiss(id)}>
              {t("celebration.view")}
            </Link>
          </Button>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label={t("celebration.dismiss")}
          onClick={() => toast.dismiss(id)}
        >
          <X className="size-4" />
        </Button>
      </div>
    ),
    { id: toastId, duration: 12000 },
  );
}

export function dismissCelebrationToasts(toastIds: Iterable<string>) {
  for (const id of toastIds) {
    toast.dismiss(id);
  }
}
