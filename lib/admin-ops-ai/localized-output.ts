import { createTranslator } from "next-intl";
import type { Locale } from "@/lib/i18n/locale";
import id from "@/messages/id/adminOps.json";
import en from "@/messages/en/adminOps.json";

const messages = { id, en };

export function getOpsAiSystemText(locale: Locale = "id") {
  return createTranslator({ locale, messages: { adminOps: messages[locale] }, namespace: "adminOps.opsAi.system" });
}

export function getOpsAiBridgeText(locale: Locale = "id") {
  return createTranslator({ locale, messages: { adminOps: messages[locale] }, namespace: "adminOps.opsAi.bridge" });
}
