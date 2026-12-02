import type { Locale } from "../../../lib/i18n/locale";
import { ToggleGroup, ToggleGroupItem } from "./ToggleGroup";

export function LanguageChoices({ locale, onChange, disabled }: {
  locale: Locale;
  onChange(locale: Locale): void;
  disabled?: boolean;
}) {
  return <ToggleGroup type="single" accessibilityLabel={locale === "en" ? "Language" : "Bahasa"}
    value={locale} disabled={disabled} style={{ flexWrap: "wrap" }}
    onValueChange={value => { if (value === "id" || value === "en") onChange(value); }}>
    <ToggleGroupItem value="id" accessibilityLanguage="id-ID">Bahasa Indonesia</ToggleGroupItem>
    <ToggleGroupItem value="en" accessibilityLanguage="en-GB">English</ToggleGroupItem>
  </ToggleGroup>;
}
