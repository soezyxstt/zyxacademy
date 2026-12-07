import { describe, expect, test } from "bun:test";
import {
  canUseMiddleTruncate,
  splitForMiddleTruncate,
  splitGraphemes,
  truncateMiddle,
} from "@/lib/text-truncate";

function codePoints(text: string): string[] {
  return Array.from(text);
}

// Man ZWJ woman ZWJ girl ZWJ boy: one grapheme cluster, seven code points.
const FAMILY = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}";
// Regional indicator pair for the Indonesia flag: one grapheme cluster.
const FLAG_ID = "\u{1F1EE}\u{1F1E9}";
// Thumbs up with a skin tone modifier: one grapheme cluster.
const THUMBS = "\u{1F44D}\u{1F3FD}";
// e plus combining acute accent: one grapheme cluster, two code points.
const E_ACUTE = "e\u0301";

describe("splitGraphemes", () => {
  test("keeps a ZWJ emoji sequence in a single cluster", () => {
    expect(splitGraphemes(FAMILY)).toEqual([FAMILY]);
    expect(splitGraphemes(`${FAMILY}${FAMILY}`)).toEqual([FAMILY, FAMILY]);
  });

  test("keeps flag sequences in a single cluster", () => {
    expect(splitGraphemes(FLAG_ID)).toEqual([FLAG_ID]);
    expect(splitGraphemes(`${FLAG_ID}${FLAG_ID}`)).toEqual([
      FLAG_ID,
      FLAG_ID,
    ]);
  });

  test("keeps skin tone modifiers attached to their base emoji", () => {
    expect(splitGraphemes(THUMBS)).toEqual([THUMBS]);
    expect(splitGraphemes(`a${THUMBS}b`)).toEqual(["a", THUMBS, "b"]);
  });

  test("keeps combining marks attached to their base character", () => {
    expect(splitGraphemes(E_ACUTE)).toEqual([E_ACUTE]);
    expect(splitGraphemes(`cafe\u0301`)).toEqual(["c", "a", "f", E_ACUTE]);
  });

  test("joins back to the original string and handles empty text", () => {
    const text = `a${FAMILY}${FLAG_ID}${THUMBS}${E_ACUTE}z`;
    expect(splitGraphemes(text).join("")).toBe(text);
    expect(splitGraphemes("")).toEqual([]);
  });
});

describe("splitForMiddleTruncate", () => {
  test("returns null for strings at or below the default minimum length", () => {
    expect(splitForMiddleTruncate("")).toBeNull();
    expect(splitForMiddleTruncate("short")).toBeNull();
    expect(splitForMiddleTruncate("123456789012")).toBeNull();
  });

  test("splits strings longer than the default minimum length", () => {
    expect(splitForMiddleTruncate("1234567890123")).not.toBeNull();
  });

  test("respects a custom minimum length", () => {
    expect(splitForMiddleTruncate("abcde", { minLength: 5 })).toBeNull();
    expect(splitForMiddleTruncate("abcdef", { minLength: 5 })).not.toBeNull();
  });

  test("uses the default tail ratio clamped by the default bounds", () => {
    // 20 code points: round(20 * 0.35) = 7, inside [6, 18]
    expect(splitForMiddleTruncate("abcdefghijklmnopqrst")).toEqual({
      start: "abcdefghijklm",
      end: "nopqrst",
    });
    // 13 code points: round(13 * 0.35) = 5, clamped up to the 6 minimum
    const thirteen = splitForMiddleTruncate("1234567890123");
    expect(thirteen).not.toBeNull();
    expect(codePoints(thirteen?.end ?? "")).toHaveLength(6);
    expect(codePoints(thirteen?.start ?? "")).toHaveLength(7);
  });

  test("caps the tail at the default maximum for long strings", () => {
    // 100 code points: round(35) clamped down to the 18 maximum
    const split = splitForMiddleTruncate("a".repeat(100));
    expect(split).not.toBeNull();
    expect(codePoints(split?.end ?? "")).toHaveLength(18);
    expect(codePoints(split?.start ?? "")).toHaveLength(82);
  });

  test("partitions the original string so copying the parts restores it", () => {
    const samples = [
      "Introduction to Calculus Limits and Continuity",
      "A very long document title with several words in it",
      "1234567890123 567890",
      "🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥abcdefghij",
    ];
    for (const sample of samples) {
      const split = splitForMiddleTruncate(sample);
      expect(split).not.toBeNull();
      expect(`${split?.start ?? ""}${split?.end ?? ""}`).toBe(sample);
    }
  });

  test("preserves boundary whitespace instead of trimming it away", () => {
    // 20 code points with a space at index 13, where the default split lands
    const split = splitForMiddleTruncate("1234567890123 567890");
    expect(split?.end.startsWith(" ")).toBe(true);
    expect(split?.end).toBe(" 567890");
  });

  test("keeps surrogate pair emoji intact", () => {
    const text = `${"🔥".repeat(10)}abcdefghij`;
    const split = splitForMiddleTruncate(text);
    expect(split).not.toBeNull();
    expect(
      codePoints(split?.start ?? "").filter((char) => char === "🔥"),
    ).toHaveLength(10);
    expect(split?.end).toBe("defghij");
    expect(`${split?.start ?? ""}${split?.end ?? ""}`).toBe(text);
  });

  test("never tears ZWJ emoji clusters apart", () => {
    const text = FAMILY.repeat(20);
    const split = splitForMiddleTruncate(text);
    expect(split).not.toBeNull();
    expect(`${split?.start ?? ""}${split?.end ?? ""}`).toBe(text);
    // 20 graphemes: round(20 * 0.35) = 7 clusters in the tail
    expect(splitGraphemes(split?.end ?? "")).toHaveLength(7);
    expect(splitGraphemes(split?.start ?? "")).toHaveLength(13);
    expect(splitGraphemes(split?.end ?? "").every((part) => part === FAMILY)).toBe(true);
    expect(splitGraphemes(split?.start ?? "").every((part) => part === FAMILY)).toBe(true);
  });

  test("counts grapheme clusters, not code points, for the minimum length", () => {
    // 10 family clusters are 70 code points but only 10 graphemes
    expect(splitForMiddleTruncate(FAMILY.repeat(10))).toBeNull();
    expect(splitForMiddleTruncate(FAMILY.repeat(13))).not.toBeNull();
  });

  test("never tears flag, skin tone, or combining clusters apart", () => {
    const text = `${FLAG_ID}${THUMBS}${E_ACUTE}`.repeat(10);
    const split = splitForMiddleTruncate(text);
    expect(split).not.toBeNull();
    expect(`${split?.start ?? ""}${split?.end ?? ""}`).toBe(text);
    for (const part of [split?.start ?? "", split?.end ?? ""]) {
      for (const cluster of splitGraphemes(part)) {
        expect([FLAG_ID, THUMBS, E_ACUTE]).toContain(cluster);
      }
      // A torn cluster would start a part with a lone modifier or mark
      expect(part.startsWith("\u{1F3FD}")).toBe(false);
      expect(part.startsWith("\u0301")).toBe(false);
      expect(part.startsWith("\u200D")).toBe(false);
    }
  });

  test("honors custom tail ratio and bounds", () => {
    // round(20 * 0.5) = 10, capped by maxTailChars 4
    const capped = splitForMiddleTruncate("abcdefghijklmnopqrst", {
      tailRatio: 0.5,
      maxTailChars: 4,
    });
    expect(codePoints(capped?.end ?? "")).toHaveLength(4);
    expect(capped?.end).toBe("qrst");

    // round(20 * 0.1) = 2, raised by minTailChars 8
    const raised = splitForMiddleTruncate("abcdefghijklmnopqrst", {
      tailRatio: 0.1,
      minTailChars: 8,
    });
    expect(codePoints(raised?.end ?? "")).toHaveLength(8);
  });

  test("prioritizes maxTailChars when it is below minTailChars", () => {
    const split = splitForMiddleTruncate("a".repeat(100), {
      minTailChars: 10,
      maxTailChars: 4,
    });
    expect(codePoints(split?.end ?? "")).toHaveLength(4);
  });

  test("clamps an out of range tail ratio", () => {
    const split = splitForMiddleTruncate("abcdefghijklmnopqrst", {
      tailRatio: 5,
    });
    // Ratio clamps to 1, then the tail clamps to the 18 maximum
    expect(codePoints(split?.end ?? "")).toHaveLength(18);
    expect(codePoints(split?.start ?? "")).toHaveLength(2);
  });

  test("falls back to defaults for non finite option values", () => {
    const split = splitForMiddleTruncate("abcdefghijklmnopqrst", {
      tailRatio: Number.NaN,
      minTailChars: Number.NaN,
    });
    expect(split).toEqual({
      start: "abcdefghijklm",
      end: "nopqrst",
    });
  });

  test("always leaves at least one code point for the start", () => {
    const split = splitForMiddleTruncate("abc", { minLength: 0 });
    expect(split).not.toBeNull();
    expect(codePoints(split?.start ?? "").length).toBeGreaterThan(0);
    expect(`${split?.start ?? ""}${split?.end ?? ""}`).toBe("abc");
  });
});

describe("truncateMiddle", () => {
  test("returns the text unchanged when it fits", () => {
    expect(truncateMiddle("abc", 3)).toBe("abc");
    expect(truncateMiddle("abc", 10)).toBe("abc");
    expect(truncateMiddle("", 5)).toBe("");
    expect(truncateMiddle("🔥🔥🔥", 3)).toBe("🔥🔥🔥");
  });

  test("keeps the exact requested length with about 55 percent start and 45 percent end", () => {
    // Budget 6: start 4, end 2
    const result = truncateMiddle("1234567890", 7);
    expect(result).toBe("1234…90");
    expect(codePoints(result)).toHaveLength(7);
    // Budget 5: start 3, end 2
    expect(truncateMiddle("1234567890", 6)).toBe("123…90");
    // Budget 3: start 2, end 1
    expect(truncateMiddle("abcdefghij", 4)).toBe("ab…j");
  });

  test("keeps both sides when the budget is two", () => {
    expect(truncateMiddle("abcdefghij", 3)).toBe("a…j");
  });

  test("degenerates cleanly for tiny maximum lengths", () => {
    expect(truncateMiddle("abcdefghij", 2)).toBe("a…");
    expect(truncateMiddle("abcdefghij", 1)).toBe("…");
    expect(truncateMiddle("abcdefghij", 0)).toBe("");
    expect(truncateMiddle("abcdefghij", -3)).toBe("");
  });

  test("fits every maximum length from one upward", () => {
    const text = "Introduction to Calculus Limits and Continuity";
    for (let maxLength = 1; maxLength <= 12; maxLength += 1) {
      const result = truncateMiddle(text, maxLength);
      expect(codePoints(result).length).toBeLessThanOrEqual(maxLength);
    }
    for (let maxLength = 3; maxLength <= 12; maxLength += 1) {
      const result = truncateMiddle(text, maxLength);
      expect(codePoints(result)).toHaveLength(maxLength);
      expect(result.endsWith("y")).toBe(true);
    }
  });

  test("supports a custom ellipsis within the length budget", () => {
    expect(truncateMiddle("1234567890", 7, "...")).toBe("123...0");
    expect(truncateMiddle("1234567890", 5, "")).toBe("12390");
  });

  test("truncates an over long ellipsis to the budget", () => {
    expect(truncateMiddle("abcdef", 2, "...")).toBe("..");
  });

  test("keeps emoji code points intact", () => {
    const text = `${"🔥".repeat(5)}abcde`;
    const result = truncateMiddle(text, 5);
    expect(result).toBe("🔥🔥🔥…e");
    expect(codePoints(result)).toHaveLength(5);
  });

  test("never tears ZWJ emoji clusters apart", () => {
    const text = `${FAMILY.repeat(10)}abcdefghij`;
    const result = truncateMiddle(text, 5);
    expect(result).toBe(`${FAMILY.repeat(3)}…j`);
    expect(splitGraphemes(result)).toHaveLength(5);
    expect(splitGraphemes(result)).toEqual([
      FAMILY,
      FAMILY,
      FAMILY,
      "…",
      "j",
    ]);
  });

  test("never tears combining marks away from their base character", () => {
    const result = truncateMiddle(E_ACUTE.repeat(10), 3);
    expect(result).toBe(`${E_ACUTE}…${E_ACUTE}`);
    expect(splitGraphemes(result)).toHaveLength(3);
  });

  test("preserves the ending of the string", () => {
    const result = truncateMiddle("A very long document title here", 12);
    expect(result.endsWith("here")).toBe(true);
    expect(codePoints(result)).toHaveLength(12);
  });
});

describe("canUseMiddleTruncate", () => {
  test("accepts plain text without math or markup", () => {
    expect(canUseMiddleTruncate("Short title")).toBe(true);
    expect(canUseMiddleTruncate("Introduction to Calculus Limits")).toBe(true);
  });

  test("rejects escaped dollar signs so they stay with MathText", () => {
    expect(canUseMiddleTruncate("assistant \\$5")).toBe(false);
    expect(canUseMiddleTruncate("Price \\$5 per month")).toBe(false);
    expect(canUseMiddleTruncate("\\$5")).toBe(false);
  });

  test("rejects markdown and images as before", () => {
    expect(canUseMiddleTruncate("**bold title**")).toBe(false);
    expect(canUseMiddleTruncate("![alt](image.png)")).toBe(false);
  });
});
