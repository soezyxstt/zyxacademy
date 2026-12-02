import { useEffect } from "react";
import {
  findAdministrationBundle, matchAdministrationRoute, resolveAdministrationRedirect, type AdministrationPattern,
} from "../../../../../packages/native-parity/academic/administration/routes";
import { CourseTheme } from "../courses/ui";
import type { AcademicScreenProps } from "../contracts";
import { AdministrationBundleReview } from "./bundle-review";
import { AdministrationNotifications, AdministrationPka } from "./communications";
import { AdministrationGroups, AdministrationTokens, AdministrationUsers } from "./management";
import { useAdministrationSnapshot, useAdministrationStore } from "./provider";
import { AdministrationSchedules } from "./schedules";
import { Action, AdministrationPage, CourseStatus, useAdministrationTitle } from "./ui";
import { useAcademicCopy } from "../locale";

export { AdministrationProvider, useAdministrationSnapshot } from "./provider";

function ProtectedAdministrationScreen(props: AcademicScreenProps) {
  const localize = useAcademicCopy();
  const { path, params, query, actor, scenario, navigate, replace, back } = props;
  const { records, readError, authorized } = useAdministrationSnapshot();
  const store = useAdministrationStore();
  const route = matchAdministrationRoute(path);
  const redirect = route && resolveAdministrationRedirect(route.pattern, params, query, records.bundles);
  const target = authorized && !readError && redirect?.type === "redirect" ? redirect.target : undefined;
  useEffect(() => { if (target) replace(target); }, [target, replace]);

  const title = useAdministrationTitle(route);
  if (!authorized || actor.role !== "admin") return <AdministrationPage title={title} back={back}>
    <CourseStatus label={localize("Akses admin diperlukan.", "Admin access is required.")} error />
  </AdministrationPage>;
  if (readError) return <AdministrationPage title={title} back={back}>
    <CourseStatus label={localize("Data administrasi gagal dimuat.", "Could not load administration data.")} error retry={store.retryRead} />
  </AdministrationPage>;
  if (redirect?.type === "redirect") return <AdministrationPage title={title} back={back}>
    <CourseStatus label={localize("Membuka halaman tujuan…", "Opening destination…")} />
  </AdministrationPage>;
  if (!route || redirect?.type === "missing") return <AdministrationPage title={title} back={back}>
    <CourseStatus label={localize("Halaman atau bundle tidak ditemukan.", "Page or bundle not found.")} error />
  </AdministrationPage>;

  function content(pattern: AdministrationPattern) {
    switch (pattern) {
      case "/admin/users": return <AdministrationUsers actorId={actor.id} />;
      case "/admin/groups": return <AdministrationGroups />;
      case "/admin/tokens": return <AdministrationTokens />;
      case "/admin/schedules": return <AdministrationSchedules query={query} replace={replace} />;
      case "/admin/notifications": return <AdministrationNotifications query={query} replace={replace} />;
      case "/admin/tutorial-pka/announcements": return <AdministrationPka tab="announcements" navigate={navigate} />;
      case "/admin/tutorial-pka/registrations": return <AdministrationPka tab="registrations" navigate={navigate} />;
      case "/admin/tutorial-pka/schedules": return <AdministrationPka tab="schedules" navigate={navigate} />;
      case "/admin/courses/[slug]/review/idea/[bundleId]":
      case "/admin/courses/[slug]/review/product/[bundleId]": {
        const kind = pattern.includes("/idea/") ? "idea" : "product";
        const bundle = findAdministrationBundle(params.slug, params.bundleId, kind, records.bundles);
        const courseReview = params.slug ? `/admin/courses/${encodeURIComponent(params.slug)}/review?tab=${kind}` : "/admin/courses";
        return bundle ? <AdministrationBundleReview key={bundle.id} bundle={bundle} returnToReview={() => replace(courseReview)} /> :
          <>
            <CourseStatus label={scenario === "empty" ? localize("Belum ada bundle yang ditinjau.", "No bundles to review yet.") : localize("Bundle tidak tersedia pada mata kuliah ini.", "The bundle is unavailable in this course.")} error={scenario !== "empty"} />
            <Action label={localize("Kembali ke review materi", "Back to material review")} onPress={() => replace(courseReview)} />
          </>;
      }
      default: return null;
    }
  }
  return <AdministrationPage title={title} back={back}>{content(route.pattern)}</AdministrationPage>;
}

export function AdministrationScreen(props: AcademicScreenProps) {
  return <CourseTheme.Provider value={props.theme}>
    <ProtectedAdministrationScreen {...props} />
  </CourseTheme.Provider>;
}

export { AdministrationLiveScreen } from "./live-screen";
