import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { nativeColors } from "../../../../packages/design-tokens/native-colors";
import { NATIVE_STAGING_ORIGIN } from "../../auth/session-api";
import { useNativeSession } from "../../auth/session-provider";
import { useNativeUiLocale } from "../../auth/use-account-context";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { Label } from "../../components/Label";
import { scopedFiles, type DocumentDraftRequest, type DraftDocument, type ShareFileResult } from "../../device/files";
import { sharePublicLink, type PublicLinkResult } from "../../device/share";
import { nativeTypography } from "../../typography";

const labels = {
  id: {
    title: "Berkas dan tautan",
    pick: "Pilih PDF",
    sharePicked: "Bagikan PDF pilihan",
    release: "Lepaskan berkas",
    courseId: "ID mata kuliah",
    diktatId: "ID diktat",
    saveOrShare: "Simpan atau bagikan diktat",
    shareLink: "Bagikan tautan Zyx",
    cancelled: "Dibatalkan.",
    unavailable: "Berbagi tidak tersedia di perangkat ini.",
    unauthorized: "Akun ini tidak memiliki akses unduhan.",
    notFound: "Berkas tidak tersedia.",
    size: "Berkas melebihi 50 MB.",
    type: "Pilih berkas PDF.",
    invalidTarget: "Periksa ID mata kuliah dan diktat.",
    openFailed: "Berkas tidak dapat dibuka. Coba lagi.",
    back: "Kembali ke galeri",
    signIn: "Masuk ke akun staging",
    cancel: "Batalkan",
  },
  en: {
    title: "Files and links",
    pick: "Pick a PDF",
    sharePicked: "Share selected PDF",
    release: "Release file",
    courseId: "Course ID",
    diktatId: "Course notes ID",
    saveOrShare: "Save or share course notes",
    shareLink: "Share Zyx link",
    cancelled: "Cancelled.",
    unavailable: "Sharing is unavailable on this device.",
    unauthorized: "This account does not have download access.",
    notFound: "File unavailable.",
    size: "The file exceeds 50 MB.",
    type: "Choose a PDF file.",
    invalidTarget: "Check the course and course notes IDs.",
    openFailed: "Could not open the file. Try again.",
    back: "Back to gallery",
    signIn: "Sign in to staging",
    cancel: "Cancel",
  },
};

const target = { route: "/internal/files", locale: "id", draftId: "internal-pdf" } as const;
const pdf = { mimeTypes: ["application/pdf"], maxBytes: 50 * 1024 * 1024 } as const;

function shareMessageKey(result: ShareFileResult | PublicLinkResult): keyof typeof labels.id | null {
  if (result.status === "finished") return null;
  if (result.status === "cancelled") return "cancelled";
  if (result.status === "unavailable") return "unavailable";
  if (result.status !== "error") return null;
  if (result.issue === "unauthorized") return "unauthorized";
  if (result.issue === "not-found") return "notFound";
  if (result.issue === "size") return "size";
  if (result.issue === "type") return "type";
  if (result.issue === "invalid-target") return "invalidTarget";
  return "openFailed";
}

export default function InternalFilesRoute() {
  const router = useRouter();
  const locale = useNativeUiLocale();
  const copy = labels[locale];
  const { transport, revalidating } = useNativeSession();
  const colors = nativeColors[useColorScheme() === "dark" ? "dark" : "light"];
  const focused = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const picked = useRef<DraftDocument | null>(null);
  const [document, setDocument] = useState<DraftDocument | null>(null);
  const [message, setMessage] = useState<ReturnType<typeof shareMessageKey>>(null);
  const [busy, setBusy] = useState(false);
  const [courseId, setCourseId] = useState("");
  const [diktatId, setDiktatId] = useState("");

  const release = useCallback(() => {
    picked.current?.release();
    picked.current = null;
  }, []);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    setBusy(operation.current !== null);
    setDocument(null);
    return () => {
      focused.current = false;
      operation.current?.abort();
      release();
    };
  }, [release]));

  useEffect(() => {
    release();
    setDocument(null);
  }, [release, transport]);

  const draft = (): DocumentDraftRequest | null => transport
    ? { session: transport, target, policy: pdf, isDraftCurrent: () => focused.current }
    : null;

  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    if (!focused.current || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setMessage(null);
    try {
      await work(controller.signal);
    } finally {
      operation.current = null;
      if (focused.current) setBusy(false);
    }
  };

  const pick = () => run(async signal => {
    const request = draft();
    if (!request) return;
    const result = await scopedFiles.pickDocument({ ...request, signal });
    if (result.status === "ready") {
      if (signal.aborted || !scopedFiles.belongsToDocumentDraft(result.document, request)) {
        result.document.release();
        return;
      }
      release();
      picked.current = result.document;
      setDocument(result.document);
    } else if (!signal.aborted) {
      setMessage(shareMessageKey(result));
    }
  });

  const sharePicked = () => run(async signal => {
    const request = draft();
    if (!request || !picked.current) return;
    const result = await scopedFiles.shareDocument(picked.current, { ...request, signal });
    if (!signal.aborted) setMessage(shareMessageKey(result));
  });

  const download = () => run(async signal => {
    if (!transport) return;
    const result = await scopedFiles.shareAuthorizedDownload({
      session: transport, target: { kind: "diktat-pdf", courseId: courseId.trim(), diktatId: diktatId.trim() }, policy: pdf, signal,
    });
    if (!signal.aborted) setMessage(shareMessageKey(result));
  });

  const shareLink = () => run(async signal => {
    const result = await sharePublicLink({ url: NATIVE_STAGING_ORIGIN, title: "Zyx Academy" });
    if (!signal.aborted) setMessage(shareMessageKey(result));
  });

  const disabled = busy || revalidating;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.foreground }]}>{copy.title}</Text>
        {transport ? (
          <>
            <View style={styles.actions}>
              <Button disabled={disabled} onPress={() => void pick()}>{copy.pick}</Button>
              {document && <Button disabled={disabled} variant="outline" onPress={() => void sharePicked()}>{copy.sharePicked}</Button>}
            </View>
            {document && (
              <View style={styles.actions}>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>{document.name} · {Math.ceil(document.size / 1024)} KiB</Text>
                <Button size="sm" variant="ghost" onPress={() => { release(); setDocument(null); }}>{copy.release}</Button>
              </View>
            )}
            <Label>{copy.courseId}</Label>
            <Input accessibilityLabel={copy.courseId} autoCapitalize="none" autoCorrect={false} value={courseId} onChangeText={setCourseId} />
            <Label>{copy.diktatId}</Label>
            <Input accessibilityLabel={copy.diktatId} autoCapitalize="none" autoCorrect={false} value={diktatId} onChangeText={setDiktatId} />
            <Button disabled={disabled || !courseId.trim() || !diktatId.trim()} variant="outline" onPress={() => void download()}>{copy.saveOrShare}</Button>
          </>
        ) : (
          <Button onPress={() => router.push("/internal/session")}>{copy.signIn}</Button>
        )}
        <Button disabled={busy} variant="outline" onPress={() => void shareLink()}>{copy.shareLink}</Button>
        {busy && (
          <Button variant="ghost" onPress={() => { operation.current?.abort(); setMessage(shareMessageKey({ status: "cancelled" })); }}>{copy.cancel}</Button>
        )}
        {message && <Text accessibilityLiveRegion="polite" style={[styles.meta, { color: colors.foreground }]}>{copy[message]}</Text>}
        <Button variant="ghost" onPress={() => router.replace("/")}>{copy.back}</Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 12, paddingHorizontal: 20, paddingVertical: 24 },
  heading: { ...nativeTypography.headingBold, fontSize: 24 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  meta: { ...nativeTypography.bodyRegular, fontSize: 12, lineHeight: 16 },
});
