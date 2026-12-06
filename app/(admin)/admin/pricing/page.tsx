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
      <Skeleton className="h-5 w-40 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((field) => (
          <div key={field} className="space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </div>
      <Skeleton className="h-9 w-32 max-w-full" />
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

