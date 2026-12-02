import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { Image, Linking, Platform, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { nativeColors } from "../../../../packages/design-tokens/native-colors";
import { useNativeSession } from "../../auth/session-provider";
import { useNativeUiLocale } from "../../auth/use-account-context";
import { Button } from "../../components/Button";
import {
  belongsToPhotoDraft,
  scopedPhotos,
  type PhotoDraftTarget,
  type PhotoOutcome,
  type PhotoSource,
} from "../../device/photo";
import { nativeTypography } from "../../typography";

const labels = {
  id: {
    title: "Kamera dan galeri",
    take: "Ambil foto",
    choose: "Pilih foto",
    recover: "Pulihkan foto",
    preview: "Pratinjau foto pilihan",
    remove: "Hapus foto",
    recovered: "Foto dipulihkan",
    ready: "Foto siap",
    askPermission: "Izinkan kamera untuk mengambil foto.",
    settingsPermission: "Izinkan kamera di pengaturan perangkat.",
    noPending: "Tidak ada foto tertunda untuk draft ini.",
    cancelled: "Pemilihan foto dibatalkan.",
    busy: "Pemilih foto masih terbuka.",
    stale: "Draft sudah berubah. Pilih kembali foto.",
    unavailable: "Pemilih foto tidak tersedia di perangkat ini.",
    storage: "Status foto tidak dapat disimpan. Coba lagi.",
    size: "Foto terlalu besar. Pilih foto yang lebih kecil.",
    unreadable: "Foto tidak dapat dibaca. Pilih foto lain.",
    openFailed: "Pemilih foto tidak berhasil dibuka. Coba lagi.",
    back: "Kembali ke galeri",
    signIn: "Masuk ke akun staging",
    openSettings: "Buka pengaturan",
  },
  en: {
    title: "Camera and gallery",
    take: "Take photo",
    choose: "Choose photo",
    recover: "Recover photo",
    preview: "Selected photo preview",
    remove: "Remove photo",
    recovered: "Photo recovered",
    ready: "Photo ready",
    askPermission: "Allow camera access to take a photo.",
    settingsPermission: "Allow camera access in device settings.",
    noPending: "No pending photo for this draft.",
    cancelled: "Photo selection cancelled.",
    busy: "The photo picker is still open.",
    stale: "The draft changed. Choose the photo again.",
    unavailable: "The photo picker is unavailable on this device.",
    storage: "Could not save the photo state. Try again.",
    size: "The photo is too large. Choose a smaller photo.",
    unreadable: "Could not read the photo. Choose another.",
    openFailed: "Could not open the photo picker. Try again.",
    back: "Back to gallery",
    signIn: "Sign in to staging",
    openSettings: "Open settings",
  },
};

const target: PhotoDraftTarget = { route: "/internal/photo", locale: "id", draftId: "photo-check" };

function outcomeMessage(outcome: PhotoOutcome | null, copy: typeof labels.id): string | null {
  switch (outcome?.status) {
    case "ready":
      return `${outcome.recovered ? copy.recovered : copy.ready} · ${outcome.photo.width} × ${outcome.photo.height} px · ${Math.ceil(outcome.photo.size / 1024)} KiB`;
    case "permission-denied":
      return outcome.canAskAgain ? copy.askPermission : copy.settingsPermission;
    case "no-pending": return copy.noPending;
    case "cancelled": return copy.cancelled;
    case "busy": return copy.busy;
    case "stale": return copy.stale;
    case "unavailable": return copy.unavailable;
    case "error":
      if (outcome.issue === "storage") return copy.storage;
      if (outcome.issue === "image-size") return copy.size;
      if (outcome.issue === "unsupported-image" || outcome.issue === "decode") return copy.unreadable;
      return copy.openFailed;
    default: return null;
  }
}

export default function InternalPhotoRoute() {
  const router = useRouter();
  const locale = useNativeUiLocale();
  const copy = labels[locale];
  const { transport, revalidating } = useNativeSession();
  const colors = nativeColors[useColorScheme() === "dark" ? "dark" : "light"];
  const focused = useRef(false);
  const mounted = useRef(false);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<PhotoOutcome | null>(null);
  const photo = outcome?.status === "ready" ? outcome.photo : null;
  const request = transport ? { session: transport, target, isDraftCurrent: () => focused.current } : null;

  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; };
  }, []));
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => () => photo?.release(), [photo]);
  useEffect(() => { setOutcome(null); }, [transport]);

  const run = async (action: PhotoSource | "recover") => {
    if (!request || !focused.current || !transport?.isCurrent() || revalidating || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const result = action === "recover"
        ? await scopedPhotos.recover(request)
        : await scopedPhotos.pick(action, request);
      if (!focused.current || !transport.isCurrent()) {
        if (result.status === "ready") result.photo.release();
        return;
      }
      setOutcome(result);
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const visible = outcome?.status === "ready" && (!request || !belongsToPhotoDraft(outcome.photo, request))
    ? null
    : outcome;
  const message = outcomeMessage(visible, copy);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.foreground }]}>{copy.title}</Text>
      {transport ? (
        <>
          <View style={styles.actions}>
            <Button disabled={busy || revalidating} onPress={() => void run("camera")}>{copy.take}</Button>
            <Button disabled={busy || revalidating} variant="outline" onPress={() => void run("library")}>{copy.choose}</Button>
            {Platform.OS === "android" && (
              <Button disabled={busy || revalidating} variant="outline" onPress={() => void run("recover")}>{copy.recover}</Button>
            )}
          </View>
          {message && <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.foreground }]}>{message}</Text>}
          {visible?.status === "permission-denied" && !visible.canAskAgain && (
            <Button variant="outline" onPress={() => void Linking.openSettings()}>{copy.openSettings}</Button>
          )}
          {visible?.status === "ready" && (
            <>
              <Image
                accessibilityLabel={copy.preview}
                accessibilityRole="image"
                resizeMode="contain"
                source={{ uri: visible.photo.uri }}
                style={[styles.preview, { backgroundColor: colors.muted }]}
                onError={() => setOutcome({ status: "error", issue: "decode" })}
              />
              <Button variant="ghost" onPress={() => setOutcome(null)}>{copy.remove}</Button>
            </>
          )}
        </>
      ) : (
        <Button onPress={() => router.push("/internal/session")}>{copy.signIn}</Button>
      )}
      <Button variant="ghost" onPress={() => router.replace("/")}>{copy.back}</Button>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", gap: 12, paddingHorizontal: 20 },
  heading: { ...nativeTypography.headingBold, fontSize: 24 },
  body: { ...nativeTypography.bodyRegular, fontSize: 14, lineHeight: 21 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  preview: { width: "100%", height: 180, borderRadius: 8 },
});
