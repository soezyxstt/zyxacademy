import type { ReactNode } from "react";
import { Footer } from "@/components/footer";
import { DemoAwareMarketingLayout } from "@/components/demo/demo-marketing-layout";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { MARKETING_NAMESPACES } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

export default async function MarketingLayout({ children }: { children: ReactNode }) {
  const locale = await getAppLocale();
  const messages = await getAppMessages(locale, MARKETING_NAMESPACES);
  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      <DemoAwareMarketingLayout footer={<Footer />}>{children}</DemoAwareMarketingLayout>
    </LocaleMessagesScope>
  );
}
