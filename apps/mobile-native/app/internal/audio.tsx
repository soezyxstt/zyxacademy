import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, useSyncExternalStore } from "react";
import { AppState, Platform, ScrollView, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { nativeColors } from "../../../../packages/design-tokens/native-colors";
import { useNativeSession } from "../../auth/session-provider";
import { useNativeUiLocale } from "../../auth/use-account-context";
import { Button } from "../../components/Button";
import { Slider } from "../../components/Slider";
import { createExpoAudioPlayback, localAudioAvailable } from "../../device/audio";
import { nativeTypography } from "../../typography";

const labels = {
  id: {
    title: "Pemutaran audio",
    low: "Nada rendah",
    high: "Nada tinggi",
    position: "Posisi audio",
    pause: "Jeda",
    play: "Putar",
    seekBack: "Mundur 3 detik",
    seekForward: "Maju 3 detik",
    unavailable: "Pemutaran tersedia di Android dan iOS.",
    sessionUnavailable: "Sesi belum tersedia.",
    retrySession: "Periksa kembali sesi",
    idle: "Siap diputar",
    starting: "Menyiapkan audio…",
    playing: "Sedang diputar",
    paused: "Dijeda",
    interrupted: "Pemutaran terputus. Tekan Putar untuk lanjut.",
    ended: "Pemutaran selesai",
    error: "Audio belum dapat diputar. Coba lagi.",
    back: "Kembali ke galeri",
    cancel: "Batalkan",
    checkingSession: "Memeriksa sesi…",
    signingOut: "Sedang keluar…",
  },
  en: {
    title: "Audio playback",
    low: "Low tone",
    high: "High tone",
    position: "Audio position",
    pause: "Pause",
    play: "Play",
    seekBack: "Back 3 seconds",
    seekForward: "Forward 3 seconds",
    unavailable: "Playback is available on Android and iOS.",
    sessionUnavailable: "Session unavailable.",
    retrySession: "Check session again",
    idle: "Ready to play",
    starting: "Preparing audio…",
    playing: "Playing",
    paused: "Paused",
    interrupted: "Playback was interrupted. Press Play to resume.",
    ended: "Playback finished",
    error: "Could not play audio. Try again.",
    back: "Back to gallery",
    cancel: "Cancel",
    checkingSession: "Checking session…",
    signingOut: "Signing out…",
  },
};

function formatTime(seconds: number) {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export default function InternalAudioRoute() {
  const router = useRouter();
  const locale = useNativeUiLocale();
  const copy = labels[locale];
  const { state, transport, revalidating, refresh } = useNativeSession();
  const [audio] = useState(createExpoAudioPlayback);
  const playback = useSyncExternalStore(audio.subscribe, audio.getSnapshot, audio.getSnapshot);
  const colors = nativeColors[useColorScheme() === "dark" ? "dark" : "light"];
  const pendingSession = state.status === "loading" || state.status === "logout-pending";
  const canAttach = localAudioAvailable && !pendingSession;

  useFocusEffect(useCallback(() => {
    if (!canAttach) return;
    const detach = audio.attach(transport?.signal);
    let appActive = AppState.currentState === "active";
    let windowFocused = true;
    const updateForeground = () => audio.setForeground(appActive && windowFocused);
    const appState = AppState.addEventListener("change", state => {
      appActive = state === "active";
      updateForeground();
    });
    const blur = Platform.OS === "android" ? AppState.addEventListener("blur", () => {
      windowFocused = false;
      updateForeground();
    }) : null;
    const focus = Platform.OS === "android" ? AppState.addEventListener("focus", () => {
      windowFocused = true;
      updateForeground();
    }) : null;
    updateForeground();
    return () => {
      appState.remove();
      blur?.remove();
      focus?.remove();
      detach();
    };
  }, [audio, canAttach, transport]));

  const disabled = !playback.active || revalidating;
  const stopping = playback.phase === "playing" || playback.phase === "starting";
  const seekDisabled = disabled || playback.phase === "starting" || playback.seeking;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.foreground }]}>{copy.title}</Text>
        {canAttach ? (
          <>
            <View style={styles.actions}>
              {(["low", "high"] as const).map(source => (
                <Button key={source} variant={playback.source === source ? "secondary" : "outline"}
                  accessibilityState={{ selected: playback.source === source }} disabled={disabled}
                  onPress={() => audio.select(source)}>
                  {copy[source]}
                </Button>
              ))}
            </View>
            <Slider key={playback.source} value={playback.position} max={playback.duration} step={0.1}
              disabled={seekDisabled} accessibilityLabel={copy.position} accessibilityValueText={formatTime}
              onValueCommit={position => void audio.seekTo(position)} />
            <Text style={[styles.metadata, { color: colors.mutedForeground }]}>
              {formatTime(playback.position)} / {formatTime(playback.duration)}
            </Text>
            <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.foreground }]}>
              {copy[playback.phase]}
            </Text>
            <View style={styles.actions}>
              <Button disabled={disabled} onPress={stopping ? audio.pause : () => void audio.play()}>
                {playback.phase === "starting" ? copy.cancel : playback.phase === "playing" ? copy.pause : copy.play}
              </Button>
              <Button variant="outline" disabled={seekDisabled || playback.position <= 0}
                onPress={() => void audio.seekBy(-3)}>{copy.seekBack}</Button>
              <Button variant="outline" disabled={seekDisabled || playback.position >= playback.duration}
                onPress={() => void audio.seekBy(3)}>{copy.seekForward}</Button>
            </View>
          </>
        ) : (
          <>
            <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.foreground }]}>
              {!localAudioAvailable ? copy.unavailable
                : state.status === "loading" ? copy.checkingSession
                  : state.status === "logout-pending" && !state.retry ? copy.signingOut : copy.sessionUnavailable}
            </Text>
            {localAudioAvailable && state.status === "logout-pending" && state.retry &&
              <Button variant="outline" onPress={() => void refresh()}>{copy.retrySession}</Button>}
          </>
        )}
        <Button variant="ghost" onPress={() => router.replace("/")}>{copy.back}</Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", gap: 12, padding: 20, width: "100%", maxWidth: 672, alignSelf: "center" },
  heading: { ...nativeTypography.headingBold, fontSize: 24 },
  body: { ...nativeTypography.bodyRegular, fontSize: 16, lineHeight: 24 },
  metadata: { ...nativeTypography.bodyRegular, fontSize: 12, fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
});
