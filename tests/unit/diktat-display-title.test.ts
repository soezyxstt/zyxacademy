import { describe, expect, test } from "bun:test";
import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";

describe("canonical student Diktat titles", () => {
  test.each([
    ["fi1101",1,"Vektor","Vektor: lembar review"],
    ["fi1101",2,"Kinematika Gerak","Kinematika gerak: lembar review"],
    ["fi1101",4,"Usaha dan Energi","Diktat: Usaha dan Energi"],
    ["fi1101",5,"Momentum dan Impuls","Diktat: Momentum dan Impuls"],
    ["ki1101",1,"Unsur Senyawa dan Tabel Periodik","Bab 1: Unsur Senyawa dan Tabel Periodik"],
    ["ki1101",2,"Konsep Mol dan Stoikiometri","Bab 2: Konsep Mol dan Stoikiometri"],
    ["ki1101",3,"Stoikiometri Larutan","Bab 3: Stoikiometri Larutan"],
    ["ki1101",4,"Redoks dan Stoikiometri","Bab 4: Redoks dan Stoikiometri"],
    ["ki1101",5,"Energi dan Perubahannya","Bab 5: Energi dan Perubahannya"],
    ["ki1101",7,"Ikatan Kimia","Bab 7: Ikatan Kimia"],
    ["ki1101",8,"Struktur Molekul dan Teori Ikatan Kimia","Bab 8: Struktur Molekul dan Teori Ikatan Kimia"],
    ["ki1101",10,"Sifat cairan dan padatan","Bab 10: Sifat cairan dan padatan"],
  ] as const)("normalizes %s chapter %i using its canonical title", (courseId, chapterOrder, chapterTitle, legacyTitle) => {
    expect(canonicalDiktatDisplayTitle(legacyTitle, { courseId, chapterOrder, chapterTitle }))
      .toBe(`Diktat Bab ${chapterOrder}: ${chapterTitle}`);
  });

  test.each([
    "Diktat Bab 2: Kinematika Gerak",
    "Diktat: Vektor",
    "Kinematika Gerak: latihan tambahan",
    "Diktat: Kinematika Gerak Lanjutan",
  ])("preserves current or custom titles: %s", (title) => {
    expect(canonicalDiktatDisplayTitle(title, {
      courseId: "fi1101", chapterOrder: 2, chapterTitle: "Kinematika Gerak",
    })).toBe(title);
  });

  test("requires a matching chemistry chapter number as well as a matching title", () => {
    const title = "Bab 3: Redoks dan Stoikiometri";
    expect(canonicalDiktatDisplayTitle(title, {
      courseId: "ki1101", chapterOrder: 4, chapterTitle: "Redoks dan Stoikiometri",
    })).toBe(title);
  });

  test("leaves exam, missing chapter, invalid order, and other course titles alone", () => {
    const title = "Diktat: Vektor";
    const chapter = { courseId: "fi1101", chapterOrder: 1, chapterTitle: "Vektor" };
    expect(canonicalDiktatDisplayTitle(title, { ...chapter, examScope: { exam: "uts", chapterIds: ["1", "2"] } })).toBe(title);
    expect(canonicalDiktatDisplayTitle(title, { ...chapter, chapterTitle: null })).toBe(title);
    expect(canonicalDiktatDisplayTitle(title, { ...chapter, chapterOrder: 0 })).toBe(title);
    expect(canonicalDiktatDisplayTitle(title, { ...chapter, courseId: "ma1101" })).toBe(title);
  });
});
