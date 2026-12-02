import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { componentNames } from "../../../../packages/ui-parity/gallery";
import { useNativeUiLocale } from "../../auth/use-account-context";
import ParityGallery from "../../ParityGallery";

export default function GalleryRoute() {
  const { component, locale } = useLocalSearchParams<{ component: string; locale?: string }>();
  const router = useRouter();
  const nativeLocale = useNativeUiLocale();
  const localeOverride = locale === "id" || locale === "en" ? locale : undefined;
  const selected = componentNames.find((name) => name === component);
  if (!selected) return <Redirect href="/" />;
  return (
    <ParityGallery
      component={selected}
      locale={localeOverride ?? nativeLocale}
      onSelect={(name) => router.replace({
        pathname: "/gallery/[component]",
        params: localeOverride ? { component: name, locale: localeOverride } : { component: name },
      })}
      onOpenCaptureMenu={process.env.EXPO_PUBLIC_PARITY_CAPTURE_NAVIGATION === "1"
        ? () => router.replace("/internal/parity-capture")
        : undefined}
    />
  );
}
