export function nativeFormatLocale(locale: string): "en-GB" | "id-ID" {
  return /^en(?:-|$)/i.test(locale) ? "en-GB" : "id-ID";
}
