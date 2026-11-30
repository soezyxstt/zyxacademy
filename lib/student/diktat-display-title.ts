type ChapterDiktatTitleContext = {
  courseId: string | null | undefined;
  chapterTitle?: string | null;
  chapterOrder?: number | null;
  examScope?: object | null;
};

const comparable = (title: string) => title.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("id");

/** Name recognized legacy chapter Diktats in the student UI without modifying the reviewed artifact. */
export function canonicalDiktatDisplayTitle(title: string, context: ChapterDiktatTitleContext): string {
  const { courseId, chapterTitle, chapterOrder, examScope } = context;
  if (examScope || !chapterTitle?.trim() || chapterOrder == null || !Number.isInteger(chapterOrder) || chapterOrder < 1) {
    return title;
  }

  const label = title.trim();
  let topic: string | undefined;
  if (courseId === "fi1101") {
    topic = /^Diktat\s*:\s*(.+)$/i.exec(label)?.[1] ?? /^(.+?)\s*:\s*lembar review$/i.exec(label)?.[1];
  } else if (courseId === "ki1101") {
    const match = /^Bab\s+(\d+)\s*:\s*(.+)$/i.exec(label);
    if (match && Number(match[1]) === chapterOrder) topic = match[2];
  }

  return topic && comparable(topic) === comparable(chapterTitle)
    ? `Diktat Bab ${chapterOrder}: ${chapterTitle.trim()}`
    : title;
}
