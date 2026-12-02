"use client";

import { useTranslations } from "@/lib/i18n/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatJakartaDatetimeLocal, parseJakartaDatetimeLocal } from "@/lib/date-utils";
import { validateCoursePricing, type CoursePricing, type CoursePricingCategory } from "@/lib/student/course-pricing";

export type PricingFields = { category: CoursePricingCategory; start: string; end: string };
export function pricingFields(pricing?: CoursePricing): PricingFields {
  return { category: pricing?.category ?? "premium", start: pricing?.startsAt ? formatJakartaDatetimeLocal(new Date(pricing.startsAt.valueOf())) : "", end: pricing?.endsAt ? formatJakartaDatetimeLocal(new Date(pricing.endsAt.valueOf())) : "" };
}
export function pricingFromFields(value: PricingFields): CoursePricing {
  return validateCoursePricing({ category: value.category, startsAt: value.category === "limited_time_free" ? parseJakartaDatetimeLocal(value.start) : null, endsAt: value.category === "limited_time_free" ? parseJakartaDatetimeLocal(value.end) : null });
}
export function CoursePricingFields({ value, onChange, disabled, id }: { value: PricingFields; onChange: (value: PricingFields) => void; disabled?: boolean; id: string }) {
  const t = useTranslations("adminAcademic.courses.pricing");
  return <div className="space-y-1">
    <Label htmlFor={`${id}-pricing`} className="text-body-sm font-semibold">{t("label")}</Label>
    <Select value={value.category} onValueChange={(category) => onChange({ category: category as CoursePricingCategory, start: "", end: "" })} disabled={disabled}>
      <SelectTrigger id={`${id}-pricing`} className="h-9 bg-muted/35"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="free">{t("free")}</SelectItem><SelectItem value="limited_time_free">{t("limited_time_free")}</SelectItem><SelectItem value="premium">{t("premium")}</SelectItem></SelectContent>
    </Select>
    {value.category === "limited_time_free" && <div className="grid gap-(--compact-gap) pt-2 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor={`${id}-start`}>{t("start")}</Label><Input id={`${id}-start`} type="datetime-local" required value={value.start} onChange={(e) => onChange({ ...value, start: e.target.value })} disabled={disabled} /></div>
      <div className="space-y-1"><Label htmlFor={`${id}-end`}>{t("end")}</Label><Input id={`${id}-end`} type="datetime-local" required value={value.end} onChange={(e) => onChange({ ...value, end: e.target.value })} disabled={disabled} /></div>
    </div>}
  </div>;
}
