import { describe, expect, test } from "bun:test";
import {
  splitForMiddleTruncate,
  truncateMiddle,
} from "@/lib/text-truncate";

function codePoints(text: string): string[] {
  return Array.from(text);
}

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

  test("preserves the ending of the string", () => {
    const result = truncateMiddle("A very long document title here", 12);
    expect(result.endsWith("here")).toBe(true);
    expect(codePoints(result)).toHaveLength(12);
  });
});
