import { Redirect, useIsFocused } from "expo-router";
import { useNetworkState } from "expo-network";
import { deviceIsOffline } from "../offline/reading-access";
import { ActivityIndicator } from "react-native";
import { AuthContinuation, AuthSessionStatus } from "../auth/auth-continuation";
import { useNativeSession } from "../auth/session-provider";
import { useNativeUiLocale } from "../auth/use-account-context";

export default function InternalAppEntry() {
  const isFocused = useIsFocused();
  const { state } = useNativeSession();
  const locale = useNativeUiLocale();
  const network = useNetworkState();
  if (!isFocused) return null;
  if (process.env.EXPO_PUBLIC_PARITY_WEBVIEW === "1" || process.env.EXPO_PUBLIC_PARITY_CAPTURE_NAVIGATION === "1") {
    return <Redirect href="/gallery/separator" />;
  }
  if (state.status === "unavailable" && state.offlineIdentity) {
    if (!network.type) return <ActivityIndicator />;
    if (deviceIsOffline(network)) return <Redirect href="/offline" />;
  }
  if (state.status === "loading") return <ActivityIndicator />;
  if (state.status === "signed-in") return <AuthContinuation fallbackLocale={locale} />;
  if (state.status === "signed-out") return <Redirect href="/sign-in" />;
  return <AuthSessionStatus locale={locale} />;
}
