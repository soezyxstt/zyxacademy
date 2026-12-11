import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { createQueryClient } from "@/lib/query/client";
import id from "@/messages/id/discussions.json";
import en from "@/messages/en/discussions.json";

export function DiscussionI18nFixture({ children, locale = "id" }: { children: ReactNode; locale?: "id" | "en" }) {
  return (
    <QueryClientProvider client={createQueryClient()}>
      <NextIntlClientProvider locale={locale} messages={{ discussions: locale === "en" ? en : id, ui: { close: locale === "en" ? "Close" : "Tutup" } }} timeZone="UTC">{children}</NextIntlClientProvider>
    </QueryClientProvider>
  );
}
