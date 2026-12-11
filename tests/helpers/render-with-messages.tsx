import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { loadMessages } from "@/lib/i18n/catalogs";
import type { Locale } from "@/lib/i18n/locale";
import { createQueryClient } from "@/lib/query/client";

const [id, en] = await Promise.all([loadMessages("id"), loadMessages("en")]);
const messages = { id, en };

export function renderWithMessages(element: ReactNode, locale: Locale = "id") {
  const queryClient = createQueryClient();
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale={locale} timeZone="Asia/Jakarta" messages={messages[locale]}>
        {element}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
