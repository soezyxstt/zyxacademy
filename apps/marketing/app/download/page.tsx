import Image from "next/image";
import { ArrowDownToLine, ArrowUpRight } from "lucide-react";
import { SectionContainer } from "@zyx/components/layout/section-container";
import { MarketingPageHero } from "@zyx/components/marketing-page-hero";
import { PageOrnaments } from "@zyx/components/ui/page-ornaments";
import { buttonVariants } from "@zyx/components/ui/button";
import { getTranslations } from "../../lib/i18n-server";
import { createLocalizedMetadata } from "../../lib/site-metadata";
import { cn } from "@zyx/lib/utils";
import { selectLatestReleaseForChannel, type AppUpdateChannel, type GitHubReleaseItem } from "@zyx/lib/native/updates";

export function generateMetadata() {
  return createLocalizedMetadata({ path: "/download", titleKey: "download.title", descriptionKey: "download.description" });
}

const releasesApi = "https://api.github.com/repos/soezyxstt/zyxacademy/releases";

function getDownloadChannel(): AppUpdateChannel {
  const explicit = process.env.NEXT_PUBLIC_RELEASE_CHANNEL?.trim().toLowerCase();
  if (explicit === "nightly" || explicit === "stable") return explicit;
  const environment = process.env.ZYX_ENVIRONMENT?.trim().toLowerCase();
  if (environment === "staging" || environment === "nightly") return "nightly";
  const site = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "";
  if (site.includes("staging.")) return "nightly";
  return "stable";
}

async function readPublishedRelease(channel: AppUpdateChannel) {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "ZyxAcademyAppUpdater/1.0",
  };
  if (process.env.GITHUB_RELEASES_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_RELEASES_TOKEN}`;
  const request = (url: string) =>
    fetch(url, { headers, next: { revalidate: 300 }, signal: AbortSignal.timeout(8000) });
  try {
    if (channel === "stable") {
      const latest = await request(`${releasesApi}/latest`);
      if (latest.ok) {
        const release = selectLatestReleaseForChannel([await latest.json()], channel);
        if (release) return { release };
      } else if (latest.status !== 404) {
        return { release: null, error: `github_http_${latest.status}` };
      }
    }
    for (let page = 1; page <= 5; page++) {
      const response = await request(`${releasesApi}?per_page=100&page=${page}`);
      if (!response.ok) return { release: null, error: `github_http_${response.status}` };
      const items: GitHubReleaseItem[] = await response.json();
      const release = selectLatestReleaseForChannel(items, channel);
      if (release || !response.headers.get("link")?.includes('rel="next"')) return { release };
    }
    return { release: null };
  } catch {
    return { release: null, error: "github_network_error" };
  }
}

export default async function DownloadPage() {
  const channel = getDownloadChannel();
  const [t, channels, { release, error }] = await Promise.all([
    getTranslations("marketing.download"),
    getTranslations("common.appUpdate.channels"),
    readPublishedRelease(channel),
  ]);
  const assets = release?.downloads;
  const channelName = channels(channel === "nightly" ? "nightly" : "stable");
  const platforms = [
    { name: "Windows", icon: "windows11", format: "EXE · x64", url: assets?.windows },
    { name: "Android", icon: "android", format: "APK", url: assets?.android },
    { name: "Debian", icon: "debian", format: "DEB · x64", url: assets?.linuxDeb },
    { name: "Linux", icon: "linux", format: "AppImage · x64", url: assets?.linuxAppImage },
    { name: "macOS", icon: "apple" },
    { name: "iPhone", icon: "ios" },
  ];

  return (
    <>
      <MarketingPageHero sectionId="download" title={t("title")} description={t("description")} />
      <SectionContainer density="compact" className="overflow-hidden" backgroundContent={<PageOrnaments variant="plans" />}>
        <div className="relative mx-auto max-w-4xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 className="font-heading text-h5 font-bold">{t("platforms")}</h2>
            {release ? (
              <a href={release.releaseUrl} className="inline-flex min-h-9 items-center gap-1 text-body-xs text-muted-foreground hover:text-primary">
                {channelName} {release.version}
                {release.buildId && ` (${release.buildId})`}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </a>
            ) : (
              <p role="status" className="text-body-xs text-muted-foreground">
                {error ? t("error") : t("empty", { channel: channelName })}
              </p>
            )}
          </div>
          <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:grid-cols-3 md:gap-3">
            {platforms.map(({ name, icon, format, url }) => {
              const className = cn(
                buttonVariants({ variant: "outline" }),
                "h-auto min-h-16 w-full justify-start gap-2.5 rounded-lg px-3 py-2 text-left no-underline! sm:px-4",
                !url && "bg-muted/55 text-muted-foreground disabled:opacity-100",
              );
              const contents = (
                <>
                  <Image
                    src={`/platforms/${icon}.svg`}
                    alt=""
                    width={28}
                    height={28}
                    className={cn("size-7 shrink-0 object-contain", !url && "opacity-50 grayscale", (icon === "apple" || icon === "ios") && "dark:invert")}
                  />
                  <span className="min-w-0">
                    <span className="block font-semibold">{name}</span>
                    <span className="block whitespace-normal text-body-xs font-normal text-muted-foreground">{url ? format : t("unavailable")}</span>
                  </span>
                  {url && <ArrowDownToLine className="ml-auto size-4 text-brand-primary" aria-hidden />}
                </>
              );
              return (
                <li key={name}>
                  {url ? (
                    <a href={url} aria-label={`${t("verb")} ${name} (${format})`} className={className}>
                      {contents}
                    </a>
                  ) : (
                    <button type="button" disabled className={className}>
                      {contents}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </SectionContainer>
    </>
  );
}
