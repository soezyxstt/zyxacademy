import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Calculator } from "lucide-react";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { CustomPriceEstimator } from "@/components/admin/custom-price-estimator";
import { TutorFeeEstimator } from "@/components/admin/tutor-fee-estimator";
import { VoucherManagementTab } from "@/components/admin/voucher-management-tab";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { pageTitle } from "@/lib/site";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";
import { PricingDiscountSettings } from "@/components/admin/pricing-discount-settings";
import { getPricingDiscounts } from "@/lib/pricing-settings";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("pricing.title")), description: t("pricing.description") };
}

async function DiscountsContent() {
  try {
    await assertAdmin();
  } catch {
    redirect("/");
  }
  const discounts = await getPricingDiscounts();
  return <PricingDiscountSettings initialSettings={discounts} />;
}

export function DiscountsFallback() {
  return (
    <AdminLoadingStatus className="space-y-4">
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="divide-y divide-border/60 border-y border-border/60">
        {[0, 1].map((row) => (
          <div
            key={row}
            className="grid min-w-0 grid-cols-2 items-end gap-(--compact-gap) py-(--row-padding) lg:grid-cols-[1fr_100px_1fr_1fr]"
          >
            <Skeleton className="h-5 w-24 max-w-full self-center" />
            {[0, 1, 2].map((field) => (
              <div key={field} className="min-w-0 space-y-1.5">
                <Skeleton className="h-3.5 w-20 max-w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-9 w-28 max-w-full shrink-0" />
      </div>
    </AdminLoadingStatus>
  );
}

export default async function AdminPricingPage() {
  const t = await getTranslations("adminOps");
  return (
    <div>
      <AdminPageHeader
        icon={Calculator}
        title={<TranslatedText namespace="adminOps" messageKey="pricing.title" />}
      />

      <Tabs defaultValue="student-pricing" paramKey="tab">
        <TabsList>
          <TabsTrigger value="student-pricing">{t("pricing.studentTab")}</TabsTrigger>
          <TabsTrigger value="tutor-fee">{t("pricing.tutorTab")}</TabsTrigger>
          <TabsTrigger value="vouchers">{t("pricing.voucherTab")}</TabsTrigger>
          <TabsTrigger value="discounts">{t("discountSettings.title")}</TabsTrigger>
        </TabsList>

        <TabsContent value="student-pricing">
          <CustomPriceEstimator />
        </TabsContent>

        <TabsContent value="tutor-fee">
          <TutorFeeEstimator />
        </TabsContent>

        <TabsContent value="vouchers">
          <VoucherManagementTab />
        </TabsContent>
        <TabsContent value="discounts">
          <Suspense fallback={<DiscountsFallback />}>
            <DiscountsContent />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
}

