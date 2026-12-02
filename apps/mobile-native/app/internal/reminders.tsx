import { useState } from "react";
import { useRouter } from "expo-router";
import { Linking, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { nativeColors } from "../../../../packages/design-tokens/native-colors";
import { useNativeSession } from "../../auth/session-provider";
import { useNativeAccountContext, useNativeUiLocale } from "../../auth/use-account-context";
import { Button } from "../../components/Button";
import { isStudyReminderAccount } from "../../device/reminder-eligibility";
import { DEFAULT_STUDY_REMINDER_CONFIG, expoReminders, type ReminderOutcome } from "../../device/reminders";
import { nativeTypography } from "../../typography";

const labels = {
  id: {
    title: "Pengingat belajar",
    allowNotifications: "Izinkan notifikasi",
    scheduleTest: "Jadwalkan uji",
    disable: "Matikan pengingat",
    eligible: "Pengingat belajar tersedia untuk akun siswa.",
    checkingAccess: "Memeriksa akses akun.",
    disabled: "Pengingat belajar dimatikan.",
    permissionRequired: "Izinkan notifikasi sebelum menjadwalkan pengingat.",
    unavailable: "Pengingat lokal tidak tersedia di perangkat ini.",
    stale: "Sesi berubah. Masuk kembali untuk menjadwalkan pengingat.",
    retry: "Jadwal belum tersinkron. Coba lagi.",
    allowed: "Notifikasi diizinkan.",
    unsupported: "Izin notifikasi tidak tersedia.",
    notAllowed: "Izin notifikasi belum diberikan.",
    back: "Kembali ke galeri",
    signIn: "Masuk ke akun staging",
    openSettings: "Buka pengaturan",
    checkAccess: "Periksa kembali akses akun",
  },
  en: {
    title: "Study reminders",
    allowNotifications: "Allow notifications",
    scheduleTest: "Schedule test",
    disable: "Turn off reminders",
    eligible: "Study reminders are available for student accounts.",
    checkingAccess: "Checking account access.",
    disabled: "Study reminders are off.",
    permissionRequired: "Allow notifications before scheduling a reminder.",
    unavailable: "Local reminders are unavailable on this device.",
    stale: "Your session changed. Sign in again to schedule reminders.",
    retry: "The schedule has not synced. Try again.",
    allowed: "Notifications are allowed.",
    unsupported: "Notification permissions are unavailable.",
    notAllowed: "Notification permission has not been granted.",
    back: "Back to gallery",
    signIn: "Sign in to staging",
    openSettings: "Open settings",
    checkAccess: "Check account access again",
  },
};

function describe(result: ReminderOutcome, enabled: boolean, time: string, copy: typeof labels.id, locale: "id" | "en") {
  switch (result.status) {
    case "synced":
      if (!enabled) return copy.disabled;
      return locale === "en"
        ? `Daily reminder saved for ${time}, before quiet hours are applied.`
        : `Jadwal harian disimpan untuk pukul ${time} sebelum penyesuaian jam hening.`;
    case "permission-required": return copy.permissionRequired;
    case "unavailable": return copy.unavailable;
    case "stale": return copy.stale;
    case "retry": return copy.retry;
  }
}

export default function InternalRemindersRoute() {
  const router = useRouter();
  const locale = useNativeUiLocale();
  const copy = labels[locale];
  const { transport, revalidating } = useNativeSession();
  const { context, failed, retry } = useNativeAccountContext();
  const eligible = isStudyReminderAccount(context);
  const colors = nativeColors[useColorScheme() === "dark" ? "dark" : "light"];
  const [feedback, setFeedback] = useState<{ session: typeof transport; message: string; settings?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const currentFeedback = feedback?.session === transport ? feedback : null;

  const perform = async (action: "permission" | "schedule" | "cancel") => {
    if (!eligible || !context || !transport?.isCurrent() || revalidating || busy) return;
    const accountLocale = context.locale;
    setBusy(true);
    try {
      if (action === "permission") {
        const permission = await expoReminders.requestPermission(transport, accountLocale);
        if (transport.isCurrent()) setFeedback({
          session: transport,
          message: permission.status === "granted" ? copy.allowed : permission.status === "unsupported"
            ? copy.unsupported : copy.notAllowed,
          settings: permission.status === "denied" && !permission.canAskAgain,
        });
        return;
      }
      const config = await expoReminders.loadSettings(transport) ?? DEFAULT_STUDY_REMINDER_CONFIG;
      const next = new Date(Date.now() + 120_000);
      const enabled = action === "schedule";
      const update = enabled
        ? { ...config, enabled, frequency: "daily" as const, hour: next.getHours(), minute: next.getMinutes() }
        : { ...config, enabled };
      const result = await expoReminders.updateSettings(transport, update, accountLocale);
      const time = `${String(update.hour).padStart(2, "0")}:${String(update.minute).padStart(2, "0")}`;
      if (transport.isCurrent()) setFeedback({ session: transport, message: describe(result, enabled, time, copy, locale) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.foreground }]}>{copy.title}</Text>
      {transport && eligible && (
        <>
          <View style={styles.actions}>
            <Button disabled={busy || revalidating} onPress={() => void perform("permission")}>{copy.allowNotifications}</Button>
            <Button variant="outline" disabled={busy || revalidating} onPress={() => void perform("schedule")}>{copy.scheduleTest}</Button>
            <Button variant="outline" disabled={busy || revalidating} onPress={() => void perform("cancel")}>{copy.disable}</Button>
          </View>
          {currentFeedback && <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.foreground }]}>{currentFeedback.message}</Text>}
          {currentFeedback?.settings && <Button variant="outline" onPress={() => void Linking.openSettings()}>{copy.openSettings}</Button>}
        </>
      )}
      {transport && !eligible && (
        failed ? <Button onPress={retry}>{copy.checkAccess}</Button>
          : <Text style={[styles.body, { color: colors.foreground }]}>{context
            ? copy.eligible : copy.checkingAccess}</Text>
      )}
      {!transport && (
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
});
