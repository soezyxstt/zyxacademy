import { useRouter } from "expo-router";
import { Text, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { nativeColors } from "../../../../packages/design-tokens/native-colors";
import { useNativeBrowserLogin } from "../../auth/browser-login";
import { useNativeSession } from "../../auth/session-provider";
import { useNativeAccountContext, useNativeUiLocale } from "../../auth/use-account-context";
import { Button } from "../../components/Button";

const labels = {
  id: {
    title: "Akun staging",
    google: "Masuk dengan Google",
    unavailableBuild: "Untuk masuk, buka build internal Zyx Academy.",
    roles: "Peran akun",
    role: { admin: "Admin", tutor: "Tutor", murid: "Murid" },
    signOut: "Keluar",
    retry: "Coba lagi",
    revokeFailed: "Sesi belum berhasil dicabut. Periksa koneksi lalu coba lagi.",
    sessionUnavailable: "Sesi belum dapat diperiksa.",
    signInFailed: "Gagal masuk. Coba lagi.",
    back: "Kembali ke galeri",
    cancel: "Batalkan",
    checkingSession: "Memeriksa sesi…",
    signingOut: "Sedang keluar…",
    checkAccess: "Periksa kembali akses akun",
  },
  en: {
    title: "Staging account",
    google: "Sign in with Google",
    unavailableBuild: "Open the Zyx Academy internal build to sign in.",
    roles: "Account roles",
    role: { admin: "Admin", tutor: "Tutor", murid: "Student" },
    signOut: "Sign out",
    retry: "Try again",
    revokeFailed: "Could not revoke the session. Check your connection and try again.",
    sessionUnavailable: "Could not check your session.",
    signInFailed: "Could not sign in. Try again.",
    back: "Back to gallery",
    cancel: "Cancel",
    checkingSession: "Checking session…",
    signingOut: "Signing out…",
    checkAccess: "Check account access again",
  },
};

export default function InternalSessionRoute() {
  const router = useRouter();
  const locale = useNativeUiLocale();
  const copy = labels[locale];
  const { state, logout, refresh } = useNativeSession();
  const account = useNativeAccountContext();
  const login = useNativeBrowserLogin();
  const colors = nativeColors[useColorScheme() === "dark" ? "dark" : "light"];
  const busy = login.status === "opening" || login.status === "exchanging";
  return (
    <SafeAreaView style={{ flex: 1, justifyContent: "center", gap: 12, paddingHorizontal: 20, backgroundColor: colors.background }}>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontFamily: "Lexend-Bold", fontSize: 24 }}>{copy.title}</Text>
      {state.status === "signed-out" && login.isAvailable && <Button isLoading={busy} onPress={() => void login.signIn(undefined, true)}>{copy.google}</Button>}
      {state.status === "signed-out" && !login.isAvailable &&
        <Text style={{ color: colors.foreground }}>{copy.unavailableBuild}</Text>}
      {busy && <Button variant="ghost" onPress={login.cancel}>{copy.cancel}</Button>}
      {state.status === "signed-in" && account.context &&
        <Text style={{ color: colors.foreground }}>{copy.roles}: {account.context.roles.map((role) => copy.role[role]).join(", ")}</Text>}
      {state.status === "signed-in" && account.failed &&
        <Button variant="outline" onPress={account.retry}>{copy.checkAccess}</Button>}
      {state.status === "signed-in" && <Button onPress={() => void logout()}>{copy.signOut}</Button>}
      {state.status === "loading" && <Text style={{ color: colors.foreground }}>{copy.checkingSession}</Text>}
      {(state.status === "unavailable" || (state.status === "logout-pending" && state.retry)) &&
        <Button onPress={() => void refresh()}>{copy.retry}</Button>}
      {state.status === "logout-pending" && <Text style={{ color: colors.foreground }}>
        {state.retry ? copy.revokeFailed : copy.signingOut}
      </Text>}
      {state.status === "unavailable" && <Text style={{ color: colors.foreground }}>{copy.sessionUnavailable}</Text>}
      {login.status === "error" && <Text accessibilityRole="alert" style={{ color: colors.foreground }}>{copy.signInFailed}</Text>}
      <Button variant="ghost" onPress={() => router.replace("/")}>{copy.back}</Button>
    </SafeAreaView>
  );
}
