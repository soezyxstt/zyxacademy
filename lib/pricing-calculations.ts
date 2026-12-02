import { getComponentPriceQuote, type PricingDiscounts } from "./pricing-discounts";
import { getJakartaCalendarDate } from "./date-utils";
import type { PlanKey } from "./plan-tiers";

export const INTRO_PRICE_START = "2026-09-12";
export const REGULAR_PRICE_START = "2026-11-01";
export const INTRO_DISCOUNT_PERCENT = 40;
export type PlanPricingPhase = "before" | "intro" | "regular";

export function getPlanPricingPhase(now: Date = new Date()): PlanPricingPhase {
  const day = getJakartaCalendarDate(now);
  return day < INTRO_PRICE_START ? "before" : day < REGULAR_PRICE_START ? "intro" : "regular";
}

export function formatPlanPrice(amount: number, locale = "id-ID"): string {
  return "Rp " + amount.toLocaleString(locale);
}


// ==========================================
// 1. CONSTANTS
// ==========================================
export { DEFAULT_PERSONS, MIN_PERSONS, MAX_PERSONS, DEFAULT_COURSES, MIN_COURSES, MAX_COURSES, CORE_SUBJECTS, planSubjectName } from "./pricing-selection";

export const CUSTOM_DEFAULT_MEETINGS = 15;
export const CUSTOM_MIN_MEETINGS = 5;
export const CUSTOM_MEETING_STEP = 5;

// ==========================================
// 2. PRICING LOGIC & MATHEMATICAL FORMULATION
// ==========================================

export const roundToFive = (num: number) => Math.ceil(num / 5) * 5;

/**
 * Component 1: Platform & Resource Access Cost
 * Calibrated exponents: Nc = 0.55 (Course Scaling), Np = 0.85 (Person Scaling)
 */
export const getPlatformCost = (baseConstant: number, courseCount: number, persons: number) => {
  return 1000 * roundToFive(baseConstant * Math.pow(courseCount, 0.55) * Math.pow(persons, 0.85));
};

/**
 * Component 2: In-Person / Online Tutorial Session Cost
 * Exponent: Np = 0.44 (Group Sharing Discount for Tutor Fee)
 */
export const getTutorialCost = (meetCount: number, baseConstant: number, persons: number) => {
  const costPerSession = roundToFive(baseConstant * Math.pow(persons, 0.44));
  return meetCount * 1000 * costPerSession;
};

function roundPlanTotal(rawPrice: number, persons: number): number {
  // The price is in Rupiah. Round the price in thousands to a multiple of 5 * persons (defaulting to 5).
  const priceInThousands = rawPrice / 1000;
  const multiple = 5 * (persons || 1);
  const roundedInThousands = Math.ceil(priceInThousands / multiple) * multiple;
  return roundedInThousands * 1000;
}

function getRegularComponents(platform: number, tutorial: number, persons: number) {
  const total = Math.ceil(roundPlanTotal(platform + tutorial, persons) * 100 / (100 - INTRO_DISCOUNT_PERCENT));
  const regularPlatform = tutorial ? Math.ceil(platform * 100 / (100 - INTRO_DISCOUNT_PERCENT)) : total;
  return { platform: regularPlatform, tutorial: total - regularPlatform };
}

/**
 * Calculates the total price for a given plan reactively.
 */
const calculateIntroductoryPrice = (
  plan: 'free' | 'minimal' | 'essential' | 'premium' | 'custom',
  persons: number,
  courses: number
): number => {
  let rawPrice = 0;
  switch (plan) {
    case 'free':
      return 0;
    case 'minimal':
      rawPrice = getPlatformCost(250, courses, persons);
      break;

    case 'essential': {
      const tutorialComponent = getTutorialCost(15, 155, persons);
      const platformComponent = getPlatformCost(250, courses, persons);
      rawPrice = tutorialComponent + platformComponent;
      break;
    }

    case 'premium': {
      const tutorialComponent = getTutorialCost(30, 155, persons);
      // Premium platform uses base constant 285 due to On-Demand Assignment Consultation
      const platformComponent = getPlatformCost(285, courses, persons);
      rawPrice = tutorialComponent + platformComponent;
      break;
    }

    case 'custom':
    default:
      return 0; // Handled as "Hubungi Kami" string in UI
  }

  return roundPlanTotal(rawPrice, persons);
};

export type CustomPlanPriceQuote = {
  beforeDiscount: number;
  beforeDiscountPerPerson: number;
  afterDiscount: number;
  afterDiscountPerPerson: number;
  discountAmount: number;
  discountAmountPerPerson: number;
  discountPercent: number;
  voucherDiscountPercent?: number;
  voucherDiscountAmount?: number;
  voucherDiscountAmountPerPerson?: number;
  finalPrice?: number;
  finalPricePerPerson?: number;
  totalSavings?: number;
};

/**
 * Estimates a custom package using the shared platform and tutorial components.
 * Custom tutorial quantities are intentionally limited to positive multiples of five.
 */
export function getCustomPlanPriceQuote(
  meetings: number,
  persons: number,
  courses: number,
  voucherDiscountPercent?: number,
  settings?: PricingDiscounts,
  now = new Date(),
): CustomPlanPriceQuote {
  const quantities = [meetings, persons, courses];
  if (!quantities.every((value) => Number.isInteger(value) && value > 0)) {
    throw new RangeError("Jumlah pertemuan, mata kuliah, dan anggota harus berupa bilangan bulat positif.");
  }
  if (meetings < CUSTOM_MIN_MEETINGS || meetings % CUSTOM_MEETING_STEP !== 0) {
    throw new RangeError(`Jumlah pertemuan harus kelipatan ${CUSTOM_MEETING_STEP}.`);
  }
  if (voucherDiscountPercent !== undefined) {
    if (!Number.isInteger(voucherDiscountPercent) || voucherDiscountPercent < 1 || voucherDiscountPercent > 100) {
      throw new RangeError("Persentase diskon voucher harus berupa bilangan bulat antara 1 dan 100.");
    }
  }

  const platformComponent = getPlatformCost(250, courses, persons);
  const tutorialComponent = getTutorialCost(meetings, 155, persons);
  const legacyTotal = roundPlanTotal(platformComponent + tutorialComponent, persons);
  const regular = getRegularComponents(platformComponent, tutorialComponent, persons);
  const componentQuote = settings ? getComponentPriceQuote(
    regular.platform, regular.tutorial, settings, now,
  ) : undefined;
  const afterDiscount = componentQuote?.price ?? legacyTotal;
  const beforeDiscount = componentQuote?.regularPrice ?? Math.ceil((legacyTotal * 100) / (100 - INTRO_DISCOUNT_PERCENT));
  const beforeDiscountPerPerson = Math.round(beforeDiscount / persons);
  const afterDiscountPerPerson = Math.round(afterDiscount / persons);
  const discountAmount = beforeDiscount - afterDiscount;
  const discountAmountPerPerson = beforeDiscountPerPerson - afterDiscountPerPerson;

  let voucherDiscountAmount: number | undefined;
  let voucherDiscountAmountPerPerson: number | undefined;
  let finalPrice: number | undefined;
  let finalPricePerPerson: number | undefined;
  let totalSavings: number | undefined;

  if (voucherDiscountPercent !== undefined && voucherDiscountPercent > 0) {
    voucherDiscountAmount = Math.round(afterDiscount * (voucherDiscountPercent / 100));
    finalPrice = Math.max(0, afterDiscount - voucherDiscountAmount);
    finalPricePerPerson = Math.round(finalPrice / persons);
    voucherDiscountAmountPerPerson = Math.round(voucherDiscountAmount / persons);
    totalSavings = discountAmount + voucherDiscountAmount;
  }

  return {
    beforeDiscount,
    beforeDiscountPerPerson,
    afterDiscount,
    afterDiscountPerPerson,
    discountAmount,
    discountAmountPerPerson,
    discountPercent: componentQuote?.discountPercent ?? INTRO_DISCOUNT_PERCENT,
    voucherDiscountPercent,
    voucherDiscountAmount,
    voucherDiscountAmountPerPerson,
    finalPrice,
    finalPricePerPerson,
    totalSavings,
  };
}

export const TUTOR_FEE_SHARE_PERCENT = 70;
export const MANAGEMENT_FEE_SHARE_PERCENT = 30;

export type TutorFeeQuoteTier = {
  packagePrice: number;
  tutorialPool: number;
  tutorFeeTotal: number;
  managementFeeTotal: number;
  tutorFeePerMeeting: number;
  managementFeePerMeeting: number;
  tutorFeePerPersonPerMeeting: number;
};

export type TutorFeeQuote = {
  meetings: number;
  persons: number;
  courses: number;
  platformCost: number;
  introductory: TutorFeeQuoteTier;
  regular: TutorFeeQuoteTier;
  custom?: TutorFeeQuoteTier;
};

function buildTutorFeeQuoteTier(
  packagePrice: number,
  platformCost: number,
  meetings: number,
  persons: number,
): TutorFeeQuoteTier {
  const tutorialPool = Math.max(0, packagePrice - platformCost);
  const tutorFeeTotal = Math.round(tutorialPool * (TUTOR_FEE_SHARE_PERCENT / 100));
  const managementFeeTotal = tutorialPool - tutorFeeTotal;
  const tutorFeePerMeeting = Math.round(tutorFeeTotal / meetings);
  const managementFeePerMeeting = Math.round(managementFeeTotal / meetings);
  const tutorFeePerPersonPerMeeting = Math.round(tutorFeePerMeeting / persons);

  return {
    packagePrice,
    tutorialPool,
    tutorFeeTotal,
    managementFeeTotal,
    tutorFeePerMeeting,
    managementFeePerMeeting,
    tutorFeePerPersonPerMeeting,
  };
}

export function getTutorFeeQuote(
  meetings: number,
  persons: number,
  courses: number,
  customPackagePrice?: number,
  settings?: PricingDiscounts,
  now = new Date(),
): TutorFeeQuote {
  const quantities = [meetings, persons, courses];
  if (!quantities.every((value) => Number.isInteger(value) && value > 0)) {
    throw new RangeError("Jumlah pertemuan, mata kuliah, dan anggota harus berupa bilangan bulat positif.");
  }
  if (customPackagePrice !== undefined) {
    if (!Number.isInteger(customPackagePrice) || customPackagePrice <= 0) {
      throw new RangeError("Harga paket kustom harus berupa bilangan bulat positif.");
    }
  }

  const platformCost = getPlatformCost(250, courses, persons);
  const tutorialComponent = getTutorialCost(meetings, 155, persons);
  const regular = getRegularComponents(platformCost, tutorialComponent, persons);
  const componentQuote = settings ? getComponentPriceQuote(regular.platform, regular.tutorial, settings, now) : undefined;
  const afterDiscount = componentQuote?.price ?? roundPlanTotal(platformCost + tutorialComponent, persons);
  const beforeDiscount = componentQuote?.regularPrice ?? Math.ceil((afterDiscount * 100) / (100 - INTRO_DISCOUNT_PERCENT));
  const currentPlatform = componentQuote?.platformPrice ?? platformCost;
  const regularPlatform = settings ? regular.platform : platformCost;
  let custom: TutorFeeQuoteTier | undefined;
  if (customPackagePrice !== undefined) {
    const customPlatform = Math.min(customPackagePrice, regularPlatform);
    const discounted = settings
      ? getComponentPriceQuote(customPlatform, customPackagePrice - customPlatform, settings, now)
      : undefined;
    custom = buildTutorFeeQuoteTier(
      discounted?.price ?? customPackagePrice,
      discounted?.platformPrice ?? customPlatform,
      meetings,
      persons,
    );
  }

  return {
    meetings,
    persons,
    courses,
    platformCost: currentPlatform,
    introductory: buildTutorFeeQuoteTier(afterDiscount, currentPlatform, meetings, persons),
    regular: buildTutorFeeQuoteTier(beforeDiscount, regularPlatform, meetings, persons),
    custom,
  };
}


export function getPlanPriceQuote(
  plan: PlanKey,
  persons: number,
  courses: number,
  phase: PlanPricingPhase = getPlanPricingPhase(),
  settings?: PricingDiscounts,
  now = new Date(),
) {
  if (settings) {
    const paid = plan !== "free" && plan !== "custom";
    const platform = paid ? getPlatformCost(plan === "premium" ? 285 : 250, courses, persons) : 0;
    const meetings = plan === "essential" ? 15 : plan === "premium" ? 30 : 0;
    const tutorial = getTutorialCost(meetings, 155, persons);
    const regular = getRegularComponents(platform, tutorial, persons);
    return getComponentPriceQuote(regular.platform, regular.tutorial, settings, now);
  }
  const introductoryPrice = calculateIntroductoryPrice(plan, persons, courses);
  // Whole Rupiah, rounded up so the advertised saving is at least 40%.
  const regularPrice = Math.ceil(introductoryPrice * 100 / (100 - INTRO_DISCOUNT_PERCENT));
  return {
    price: phase === "regular" ? regularPrice : introductoryPrice,
    regularPrice,
    discountPercent: phase === "intro" && introductoryPrice > 0 ? INTRO_DISCOUNT_PERCENT : 0,
    isIntroductory: phase === "intro" && introductoryPrice > 0,
  };
}

export function calculatePlanPrice(plan: PlanKey, persons: number, courses: number, now: Date = new Date(), settings?: PricingDiscounts): number {
  return getPlanPriceQuote(plan, persons, courses, getPlanPricingPhase(now), settings, now).price;
}

/** Builds a plan-specific WhatsApp URL from an already verified public number. */
export const buildWhatsAppPlanUrl = (
  rawNumber: string,
  planKey: 'free' | 'minimal' | 'essential' | 'premium' | 'custom',
  planName: string,
  persons: number,
  courses: number,
  selectedCourses?: string[],
  phase: PlanPricingPhase = getPlanPricingPhase(),
  settings?: PricingDiscounts,
  locale: "id" | "en" = "id",
): string => {
  const digits = rawNumber.replace(/\D/g, "");
  if (digits.length < 8) {
    throw new Error("A valid public WhatsApp number is required.");
  }

  let courseDetails = "";
  if (selectedCourses && selectedCourses.length > 0) {
    courseDetails = ` (${selectedCourses.join(", ")})`;
  }

  let message = "";
  if (locale === "en") {
    const group = `a group of ${persons} ${persons === 1 ? "person" : "people"} taking ${courses} ${courses === 1 ? "course" : "courses"}${courseDetails}`;
    message = `Hello, I would like to sign up for the ${planName} plan for ${group}.`;
    if (planKey === "custom") message += " I would like to discuss our study needs.";
  } else if (planKey === 'custom') {
    message = `Halo Admin, saya ingin mendaftar paket Custom untuk grup berisi ${persons} orang dengan total ${courses} mata kuliah${courseDetails}. Saya ingin berkonsultasi mengenai kebutuhan khusus kami.`;
  } else {
    message = `Halo Admin, saya ingin mendaftar paket ${planName} untuk grup berisi ${persons} orang dengan total ${courses} mata kuliah${courseDetails}.`;
  }

  if (planKey !== "custom" && planKey !== "free") {
    const quote = getPlanPriceQuote(planKey, persons, courses, phase, settings);
    if (locale === "en") {
      message += ` The total per semester is ${formatPlanPrice(quote.price, "en-US")}.`;
      if (quote.isIntroductory) {
        if (!settings) message += " The 40% introductory discount ends on October 31, 2026 at 11:59 PM WIB.";
        message += ` The regular price${settings ? "" : " from November 1, 2026"} is ${formatPlanPrice(quote.regularPrice, "en-US")}. Please confirm the price at payment.`;
      }
    } else {
      message += ` Total paket per semester: ${formatPlanPrice(quote.price)}.`;
      if (settings && quote.isIntroductory) {
        message += ` Harga reguler: ${formatPlanPrice(quote.regularPrice)}. Mohon konfirmasi harga saat pembayaran.`;
      } else if (quote.isIntroductory) {
        message += ` Harga perkenalan hemat 40% berlaku sampai 31 Oktober 2026 pukul 23.59 WIB. Harga reguler mulai 1 November 2026: ${formatPlanPrice(quote.regularPrice)}. Mohon konfirmasi harga saat pembayaran.`;
      }
    }
  }

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
};
