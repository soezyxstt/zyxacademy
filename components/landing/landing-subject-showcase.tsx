import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getTranslations } from "@/lib/i18n/server";

const subjectSpecs = [
  {
    id: "calc",
    tagKey: "subjects.calculusTag",
    titleKey: "subjects.calculusTitle",
    blurbKey: "subjects.calculusDescription",
    topicsKey: "subjects.calculusTopics",
  },
  {
    id: "phys",
    tagKey: "subjects.physicsTag",
    titleKey: "subjects.physicsTitle",
    blurbKey: "subjects.physicsDescription",
    topicsKey: "subjects.physicsTopics",
  },
  {
    id: "chem",
    tagKey: "subjects.chemistryTag",
    titleKey: "subjects.chemistryTitle",
    blurbKey: "subjects.chemistryDescription",
    topicsKey: "subjects.chemistryTopics",
  },
  {
    id: "comp",
    tagKey: "subjects.computingTag",
    titleKey: "subjects.computingTitle",
    blurbKey: "subjects.computingDescription",
    topicsKey: "subjects.computingTopics",
  },
] as const;

export async function LandingSubjectShowcase() {
  const t = await getTranslations("marketing");

  return (
    <div
      role="region"
      aria-label={t("subjects.regionLabel")}
      className="divide-y divide-border border-y border-border"
    >
      {subjectSpecs.map((subject) => {
        const topics = t.raw(subject.topicsKey) as string[];
        return (
          <article
            key={subject.id}
            className="grid gap-4 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] md:items-start md:gap-8"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-heading text-body-base font-bold text-foreground">
                  {t(subject.titleKey)}
                </h3>
                <Badge variant="outline" className="text-body-2xs">
                  {t(subject.tagKey)}
                </Badge>
              </div>
              <p className="mt-2 text-body-sm leading-relaxed text-muted-foreground">
                {t(subject.blurbKey)}
              </p>
            </div>

            <ul className="grid gap-2 sm:grid-cols-2">
              {topics.map((topic) => (
                <li
                  key={topic}
                  className="flex items-start gap-2 text-body-sm text-foreground"
                >
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{topic}</span>
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </div>
  );
}
