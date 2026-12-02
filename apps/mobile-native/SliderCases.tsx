import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { nativeColors } from "../../packages/design-tokens/native-colors";
import { sliderPosition, type SliderCaseSpec } from "../../packages/ui-parity/slider-cases";
import { Slider } from "./components/Slider";
import { nativeTypography } from "./typography";
import type { NativeAuthLocale } from "./auth/login-intent";

const englishLabels = {
  "slider-midpoint-light": "Animation speed",
  "slider-disabled-end-dark": "Audio volume",
  "slider-start-rtl-light": "Reading position",
} satisfies Record<SliderCaseSpec["id"], string>;

const commitLabels = { id: "Nilai", en: "Value" };

export function SliderCase({ item, locale }: { item: SliderCaseSpec; locale: NativeAuthLocale }) {
  const [value, setValue] = useState<number>(item.value);
  const [committed, setCommitted] = useState<number | null>(null);
  return (
    <View style={sliderPosition}>
      <Slider value={value} onValueChange={setValue} onValueCommit={setCommitted}
        min={item.min} max={item.max} step={item.step} dir={item.dir} disabled={item.disabled}
        theme={item.theme} accessibilityLabel={locale === "id" ? item.label : englishLabels[item.id]} testID={`${item.id}-control`} />
      {committed !== null && (
        <Text testID={`${item.id}-commit`} accessibilityLiveRegion="polite"
          style={[styles.commit, { color: nativeColors[item.theme].foreground }]}>
          {commitLabels[locale]} {committed}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  commit: { ...nativeTypography.bodyRegular, marginTop: 4, textAlign: "center", fontSize: 12, lineHeight: 16 },
});
