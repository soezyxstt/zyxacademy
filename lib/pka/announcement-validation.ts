import { z } from "zod";
import { pkaAnnouncementTitleLimit, pkaAnnouncementBodyLimit } from "@/packages/academic/pka-announcement-edit";
import { isValidPkaScheduleText } from "@/packages/academic/pka-schedule-edit";

export const pkaAnnouncementTitleSchema = z.string().trim().min(1).max(pkaAnnouncementTitleLimit).refine(isValidPkaScheduleText);
export const pkaAnnouncementBodySchema = z.string().trim().min(1).max(pkaAnnouncementBodyLimit).refine(isValidPkaScheduleText);
export const pkaAnnouncementTranslationsSchema = z.object({
  en: z.object({ title: pkaAnnouncementTitleSchema.optional(), body: pkaAnnouncementBodySchema.optional() }).strict(),
}).strict().refine(({ en }) => Boolean(en.title || en.body)).nullable().optional();
