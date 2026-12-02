import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Redirect, useIsFocused, useNavigation, useRouter } from "expo-router";
import { Alert, Linking, Platform, Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { fetch } from "expo/fetch";
import { openBrowserAsync } from "expo-web-browser";
import { useNativeAccountContext, useNativeDeviceLocale } from "../../auth/use-account-context";
import { useNativeSession } from "../../auth/session-provider";
import { Button } from "../../components/Button";
import { sharePublicLink } from "../../device/share";
import { scopedFiles } from "../../device/files";
import { useDeviceNotificationSettings } from "../../device/notifications-provider";
import { offlineDocumentHref } from "../../offline/library-model";
import { subscribeOfflineReadingChanges } from "../../offline/reading-events";
import { offlineReadingSessionBlocked } from "../../offline/reading-session-storage";
import { useOfflineReadingPackages } from "../../offline/reading-hooks";
import { useOfflineReadingSession } from "../../offline/use-reading-session";
import type { NativeOfflineLocale } from "../../offline/sync-contract";
import { useOfflineCourseMetadata } from "../../offline/lifecycle-provider";
import { bindCalendarLink } from "./community/calendar-link";
import { StudentCelebrations } from "./community/celebrations";
import { ScheduleResources } from "../schedule/resources";
import { studentBrowserNotificationsAction } from "./browser-handoff";
import { bindPdfSearch, materialSharePath } from "./courses/pdf-reading";
import { matchStudentRoute } from "./routes";
import { useAssessmentPhotos } from "./assessment/device";
import { useAssessmentDrafts } from "./assessment-drafts";
import { StudentEntry, type StudentEntryProps } from "./StudentEntry";
import { OfflineCourseScreen } from "./courses";
import { offlineCourseTarget, offlineLibraryHref, type OfflineLibraryTarget, type VerifiedOfflineMaterial } from "./offline-courses";
import { useOpenAuthorizedOfflineMaterial, useStudentOfflineCourses } from "./use-offline-courses";

const notBlocked = () => false;
const diktatPdfPolicy = { mimeTypes: ["application/pdf"], maxBytes: 50 * 1024 * 1024 } as const;
const discussionImagePolicy = { mimeTypes: ["image/jpeg", "image/png", "image/webp"], maxBytes: 8 * 1024 * 1024 } as const;

export type VerifiedEntryProps = Omit<StudentEntryProps, "session" | "request" | "devicePush" | "openOfflineMaterial" | "saveDiktatPdf" | "saveCourseMaterialPdf" | "shareMaterialLink" | "shareDiscussionImage" | "renderScheduleResources" | "pdfReader" | "calendarLink" | "focused" | "resultsTimeZone"> & {
  offlineLocale?: NativeOfflineLocale;
  openOfflineMaterial?: (material: VerifiedOfflineMaterial) => void | Promise<void>;
};

/** Mount below the application's session and notification providers, inside its route shell. */
export function VerifiedStudentEntry({ offlineLocale, openOfflineMaterial, ...props }: VerifiedEntryProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const { state, transport, getSnapshot, refresh, revalidating } = useNativeSession();
  const { context, failed, retry, localeSaved } = useNativeAccountContext();
  const deviceLocale = useNativeDeviceLocale();
  const push = useDeviceNotificationSettings();
  const courseIds = useMemo(() => {
    const route = matchStudentRoute(props.path);
    if (route?.params.id) return [route.params.id];
    return route?.pattern.startsWith("/courses/tutorial-pka") ? ["tutorial-pka"] : [];
  }, [props.path]);
  const storedLocale = state.status === "unavailable" ? state.offlineIdentity?.locale : undefined;
  const locale = context?.locale ?? storedLocale ?? offlineLocale ?? deviceLocale;
  const metadata = useOfflineCourseMetadata(courseIds, locale);
  const reading = useOfflineReadingSession(locale);
  const packages = useOfflineReadingPackages(locale);
  const openLibrary = props.openOfflineLibrary ?? ((target?: OfflineLibraryTarget) => router.push(offlineLibraryHref(locale, target)));
  const identity = transport?.scope ?? reading.scope;
  const identityKey = identity ? JSON.stringify([identity.origin, identity.accountId, identity.sessionId]) : "";
  const [revokedSession, setRevokedSession] = useState("");
  useLayoutEffect(() => {
    if (!identityKey) return;
    if (metadata.status === "revoked") setRevokedSession(identityKey);
    else if (metadata.status === "ready") setRevokedSession(current => current === identityKey ? "" : current);
  }, [identityKey, metadata.status]);
  const readBlocked = useCallback(() => Boolean(identity && offlineReadingSessionBlocked(identity)), [identity]);
  const blocked = useSyncExternalStore(subscribeOfflineReadingChanges, readBlocked, notBlocked);
  const revoked = blocked || metadata.status === "revoked" || Boolean(identityKey && revokedSession === identityKey && metadata.status !== "ready");
  const readingScope = revoked ? null : reading.scope;
  const target = useMemo(() => offlineCourseTarget(props.path), [props.path]);
  const saved = useStudentOfflineCourses({ scope: reading.offline ? readingScope : null, verifiedUntil: reading.verifiedUntil });
  const visibleCourses = reading.offline ? saved.courses : metadata.snapshot?.courses ?? [];
  const visibleMaterial = target.kind === "material" && visibleCourses.some(course => course.id === target.courseId
    && course.materials.filter(material => material.id === target.materialId).length === 1);
  const openSaved = useOpenAuthorizedOfflineMaterial({
    scope: visibleMaterial && packages.available ? readingScope : null,
    verifiedUntil: reading.verifiedUntil,
    target,
    readPackage: packages.read,
    open: openOfflineMaterial ?? (material => {
      if (navigation.isFocused()) router.push(offlineDocumentHref(locale, material.resource, material.section));
    }),
    onUnavailable: () => {
      Alert.alert(locale === "en" ? "The saved material is unavailable." : "Materi tersimpan tidak tersedia.");
      if (reading.offline) void saved.retry();
      else void metadata.retry();
    },
  });
  const prepareAssessmentImage = useCallback((path: string, signal: AbortSignal) => {
    if (!transport) return Promise.reject(new Error("Assessment image unavailable."));
    const current = () => navigation.isFocused() && getSnapshot().transport === transport && transport.isCurrent();
    return path.startsWith("https://")
      ? scopedFiles.preparePublicAssessmentImage(transport, path, signal, current, fetch)
      : scopedFiles.prepareAssessmentImage(transport, path, signal, current);
  }, [transport, navigation, getSnapshot]);
  const assessmentPhotos = useAssessmentPhotos(context?.roles.includes("murid") ? transport : null, context?.locale ?? "id");
  const drafts = useAssessmentDrafts(context?.roles.includes("murid") ? transport : null, context?.locale ?? "id");
  if (reading.offline) {
    if (!readingScope) return <View>
      <Text accessibilityLiveRegion="polite">{locale === "en" ? "No verified offline access." : "Akses offline belum dapat diverifikasi."}</Text>
      <Button onPress={() => void refresh()}>{locale === "en" ? "Try again" : "Coba lagi"}</Button>
    </View>;

    if (target.kind === "library") return <Redirect href={offlineLibraryHref(locale)} />;

    return <OfflineCourseScreen
      key={JSON.stringify([identityKey, locale, props.entryKey])}
      {...props}
      target={target}
      courses={saved.courses}
      status={saved.status}
      locale={locale}
      openOfflineMaterial={openSaved}
      openOfflineLibrary={openLibrary}
      retry={() => { void saved.retry(); void refresh(); }}
    />;
  }
  if (state.status !== "signed-in" || !transport?.isCurrent()) {
    return <Text accessibilityLiveRegion="polite">{state.status === "loading"
      ? locale === "en" ? "Checking session…" : "Memeriksa sesi…"
      : locale === "en" ? "Sign in to open courses." : "Masuk untuk membuka kursus."}</Text>;
  }
  if (failed) return <View><Text accessibilityRole="alert">{locale === "en" ? "Could not check access." : "Akses belum dapat diperiksa."}</Text>
    <Button onPress={retry}>{locale === "en" ? "Try again" : "Coba lagi"}</Button></View>;
  if (!context) return <Text accessibilityRole="progressbar">{locale === "en" ? "Checking access…" : "Memeriksa akses…"}</Text>;
  if (!context.roles.includes("murid")) return <Text accessibilityRole="alert">
    {context.locale === "en" ? "Sign in with a student account." : "Masuk dengan akun peserta."}
  </Text>;
  const { origin, accountId, sessionId } = transport.scope;
  const showExternalError = () => {
    if (transport?.isCurrent()) Alert.alert(context.locale === "en" ? "Unable to open this link." : "Tautan belum dapat dibuka.");
  };
  const isTargetCurrent = () => {
    const current = getSnapshot();
    return navigation.isFocused() && current.state === state && current.transport === transport && !current.revalidating &&
      state.expiresAt > Date.now() && context.accountId === accountId && context.sessionId === sessionId;
  };
  const recordOfflineReadingVisit: StudentEntryProps["recordOfflineReadingVisit"] = async (target, visitId) => {
    if (!isTargetCurrent() || !packages.canDownload || !await packages.recordVisit(target, visitId)) return;
    await metadata.retry();
    if (isTargetCurrent()) await packages.downloadAutomatically(target);
  };
  const saveDiktatPdf: StudentEntryProps["saveDiktatPdf"] = (courseId, diktatId, signal, language) => scopedFiles.shareAuthorizedDownload({
    session: transport, target: { kind: "diktat-pdf", courseId, diktatId, language }, policy: diktatPdfPolicy, signal, isTargetCurrent,
  });
  const saveCourseMaterialPdf: StudentEntryProps["saveCourseMaterialPdf"] = (courseId, materialId, title, signal) => scopedFiles.shareAuthorizedDownload({
    session: transport, target: { kind: "course-material-pdf", courseId, materialId }, policy: diktatPdfPolicy, fileName: title,
    title, signal, isTargetCurrent,
  });
  const shareMaterialLink: StudentEntryProps["shareMaterialLink"] = (target, title) => {
    const url = materialSharePath(target);
    if (!url || !isTargetCurrent()) return Promise.resolve({ status: "error", issue: "invalid-url" });
    return sharePublicLink({ url, origin, title });
  };
  const shareDiscussionImage: StudentEntryProps["shareDiscussionImage"] = (attachmentId, signal) => scopedFiles.shareAuthorizedDownload({
    session: transport, target: { kind: "discussion-image", attachmentId }, policy: discussionImagePolicy, signal, isTargetCurrent,
  });
  const shareQuizReviewAttachment: StudentEntryProps["shareQuizReviewAttachment"] = (courseId, attemptId, questionId, fileName, signal) =>
    scopedFiles.shareAuthorizedDownload({ session: transport, target: { kind: "quiz-review-attachment", courseId, attemptId, questionId }, fileName,
      policy: { mimeTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp"], maxBytes: 4 * 1024 * 1024 }, signal, isTargetCurrent });
  const pdfReader: StudentEntryProps["pdfReader"] = (Platform.OS === "android" || Platform.OS === "ios") ? {
    open: (target, signal) => scopedFiles.prepareMaterialPdf({ session: transport, target, signal, sessionExpiresAt: state.expiresAt, isTargetCurrent }),
    search: bindPdfSearch(transport, isTargetCurrent),
    renew: (target, revision, signal) => scopedFiles.renewMaterialPdf({ session: transport, target, signal, sessionExpiresAt: state.expiresAt, isTargetCurrent }, revision),
  } : undefined;
  function openExternal(path: string) {
    try {
      const url = new URL(path, origin);
      if (url.protocol !== "https:" || url.username || url.password) { showExternalError(); return; }
      if (transport?.isCurrent()) void openBrowserAsync(url.href).catch(showExternalError);
    } catch { showExternalError(); }
  }
  const calendarLink = (Platform.OS === "android" || Platform.OS === "ios") && ["/calendar", "/dashboard/schedule"].includes(props.path.split(/[?#]/, 1)[0])
    ? bindCalendarLink(transport, { current: isTargetCurrent, nonce: randomUUID, open: openBrowserAsync, locale }) : undefined;
  const openBrowserNotifications = studentBrowserNotificationsAction({
    origin,
    platform: Platform.OS,
    isCurrent: () => transport.isCurrent(),
    openDefault: url => Linking.openURL(url),
    openExternal: props.openExternal,
    openProfile: props.openBrowserNotifications,
    onError: showExternalError,
  });
  return <>
    {focused && !revalidating && context.roles.length === 1 && context.accountId === accountId && context.sessionId === sessionId
      ? <StudentCelebrations key={identityKey} transport={transport} locale={context.locale} navigate={props.navigate} /> : null}
    <StudentEntry {...props} focused={focused} openExternal={props.openExternal ?? openExternal} openBrowserNotifications={openBrowserNotifications} openOfflineMaterial={openSaved} openOfflineLibrary={target.kind === "course" || target.kind === "material" || matchStudentRoute(props.path)?.pattern === "/settings" ? openLibrary : undefined} request={transport.request} devicePush={push} assessmentPhotos={props.assessmentPhotos ?? assessmentPhotos} drafts={props.drafts ?? drafts}
    openAssessmentImage={prepareAssessmentImage}
    shareQuizReviewAttachment={Platform.OS === "android" || Platform.OS === "ios" ? shareQuizReviewAttachment : undefined}
    pdfReader={pdfReader} calendarLink={calendarLink} recordOfflineReadingVisit={recordOfflineReadingVisit}
    saveCourseMaterialPdf={Platform.OS === "android" || Platform.OS === "ios" ? saveCourseMaterialPdf : undefined}
    shareMaterialLink={Platform.OS === "android" || Platform.OS === "ios" ? shareMaterialLink : undefined}
    saveDiktatPdf={Platform.OS === "android" || Platform.OS === "ios" ? saveDiktatPdf : undefined}
    shareDiscussionImage={Platform.OS === "android" || Platform.OS === "ios" ? shareDiscussionImage : undefined}
    renderScheduleResources={(bookingId, theme) => <ScheduleResources key={bookingId} bookingId={bookingId} theme={theme} role="murid" />}
    offlineCourse={{ status: revoked ? "revoked" : metadata.status, course: revoked ? null : metadata.snapshot?.courses.find(course => course.id === courseIds[0]) ?? null, retry: metadata.retry }}
    session={{ role: "student", userId: accountId, origin, sessionId, locale: context.locale }}
    onLocaleChanged={locale => { props.onLocaleChanged?.(locale); localeSaved(locale); }} />
  </>;
}
