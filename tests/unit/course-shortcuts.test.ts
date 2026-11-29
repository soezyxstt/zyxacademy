import { expect, test } from "bun:test";
import { nativeColors } from "@/packages/design-tokens/native-colors";
import { courseShortcutDesign, isCourseShortcutId } from "@/lib/native/course-shortcuts";

test("native course shortcut monograms keep levels on the same baseline without Roman numerals", () => {
  expect(courseShortcutDesign("Matematika I", "mat1")).toEqual({ monogram: "MAT1", background: nativeColors.light.brandPrimary });
  expect(courseShortcutDesign("Mathematics II", "mat2").monogram).toBe("MAT2");
  expect(courseShortcutDesign("Mekanika Fluida", "mech").monogram).toBe("MEF");
  expect(courseShortcutDesign("Perpindahan Panas dan Massa", "heat").monogram).toBe("PPDM");
  expect(courseShortcutDesign("Énergie", "é").monogram).toBe("ENE");
});

test("accepts only course IDs that can be one safe native deep-link segment", () => {
  expect(isCourseShortcutId("math_1-f9")).toBe(true);
  for (const id of ["", "..", "x/y", "a?b", "x%2f", "x".repeat(129)]) expect(isCourseShortcutId(id)).toBe(false);
});
