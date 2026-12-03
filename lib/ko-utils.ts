import { z } from "zod";

/** Converts text into a stable, URL-safe, machine-readable slug. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Normalizes and cleans markdown text derived from PDFs.
 * Handles Unicode normalization, invisible character/null character removal, and line ending normalization.
 */
export function preprocessMarkdown(text: string): string {
  if (!text) return "";

  // 1. Unicode Normalization (NFC)
  let processed = text.normalize("NFC");

  // 2. Null character removal
  processed = processed.replace(/\u0000/g, "");

  // 3. Remove invisible and formatting characters:
  // \u200B-\u200D: Zero-width space, zero-width non-joiner, zero-width joiner
  // \uFEFF: Zero-width no-break space (BOM)
  // \u200E-\u200F: Left-to-right / Right-to-left marks
  // \u202A-\u202E: Directional embedding / override
  processed = processed.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E]/g, "");

  // 4. Line ending normalization (standardize all to \n)
  processed = processed.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  return processed;
}

// Match whole commands so newline escapes such as \nprint stay intact.
const LATEX_COMMANDS_WITH_CONTROL_ESCAPE = new Set([
  "bar", "begin", "beta", "bigr", "biggr", "binom", "boldsymbol", "boxed", "bullet",
  "fallingdotseq", "fbox", "fcolorbox", "flat", "forall", "frac", "frown",
  "nabla", "natural", "ncong", "neg", "neq", "ngeq", "ngtr",
  "nLeftarrow", "nleftarrow", "nLeftrightarrow", "nleftrightarrow", "nleq", "nless",
  "nmid", "not", "notin", "nparallel", "nprec", "nRightarrow", "nrightarrow",
  "nsim", "nsubseteq", "nsucc", "nsupseteq", "nvdash", "nvDash", "nVdash", "nVDash",
  "rangle", "rbrace", "rceil", "rVert", "rfloor", "rho", "right", "rightarrow", "rvert",
  "tag", "tan", "tanh", "tbinom", "text", "textbf", "textit", "textrm", "texttt", "tfrac",
  "therefore", "theta", "tilde", "times", "to", "top", "triangle", "triangleq",
]);

// Short \n* LaTeX commands that could otherwise collide with a newline before
// single-letter variables (e.g. "\ni = 2") are only escaped inside math spans.
const MATH_ONLY_LATEX_CONTROL_COMMANDS = new Set(["ne", "ni", "nu"]);

function hasClosingMathDelimiter(str: string, startIndex: number, delimiter: "$" | "$$"): boolean {
  for (let j = startIndex; j < str.length; j++) {
    const ch = str[j];
    if (ch === "\\") {
      j++;
      continue;
    }
    if (ch === '"') return false;
    if (ch === "$") {
      if (delimiter === "$$") {
        if (str[j + 1] === "$") return true;
      } else if (str[j + 1] !== "$") {
        return true;
      }
    }
  }
  return false;
}

/** Escapes unescaped LaTeX commands and, during JSON repair, invalid escape sequences. */
export function escapeBackslashesInJsonString(str: string, { repairInvalidEscapes = true } = {}): string {
  let result = "";
  let inString = false;
  let mathDelimiter: "$" | "$$" | null = null;
  const commandName = /[a-zA-Z]+/y;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];

    if (char === '"') {
      inString = !inString;
      if (!inString) mathDelimiter = null;
    } else if (inString && char === "$") {
      const token: "$" | "$$" = str[i + 1] === "$" ? "$$" : "$";
      if (mathDelimiter === token) {
        mathDelimiter = null;
      } else if (mathDelimiter === null && hasClosingMathDelimiter(str, i + token.length, token)) {
        mathDelimiter = token;
      }
      if (token === "$$") {
        result += "$$";
        i++;
        continue;
      }
    } else if (inString && char === "\\") {
      const next = str[i + 1] ?? "";

      if (next === "\\" || next === '"') {
        result += char + next;
        i++;
        continue;
      }

      if (/^[bfnrt]$/.test(next)) {
        commandName.lastIndex = i + 1;
        const command = commandName.exec(str)?.[0];
        if (
          command &&
          (LATEX_COMMANDS_WITH_CONTROL_ESCAPE.has(command) ||
            (mathDelimiter !== null && MATH_ONLY_LATEX_CONTROL_COMMANDS.has(command)))
        ) {
          result += "\\";
        }
      } else if (repairInvalidEscapes && next !== "/") {
        const validUnicodeEscape = next === "u" && /^[0-9a-f]{4}$/i.test(str.slice(i + 2, i + 6));
        if (!validUnicodeEscape) result += "\\";
      }
    }

    result += char;
  }

  return result;
}

/**
 * Escapes raw unescaped newlines and carriage returns found inside string values in JSON.
 * This is crucial because LLMs often produce multi-line strings in JSON properties.
 */
export function escapeRawNewlinesInStrings(str: string): string {
  let result = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];

    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }

    if (char === "\\") {
      result += char;
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      result += char;
      continue;
    }

    if (inString && (char === "\n" || char === "\r")) {
      if (char === "\n") {
        result += "\\n";
      } else {
        result += "\\r";
      }
    } else {
      result += char;
    }
  }

  return result;
}

/**
 * Uses a stack to force close any unclosed braces/brackets in a truncated JSON string.
 */
export function forceCloseJson(str: string, completeObjectFieldsOnly = false): string {
  const stack: ("{" | "[")[] = [];
  let inString = false;
  let escaped = false;
  let lastTopLevelComma = -1;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (!inString) {
      if (char === "{") {
        stack.push("{");
      } else if (char === "[") {
        stack.push("[");
      } else if (char === "}") {
        if (stack[stack.length - 1] === "{") {
          stack.pop();
        }
      } else if (char === "]") {
        if (stack[stack.length - 1] === "[") {
          stack.pop();
        }
      } else if (char === "," && stack.length === 1 && stack[0] === "{") {
        lastTopLevelComma = i;
      }
    }
  }

  if (completeObjectFieldsOnly && stack[0] === "{") {
    // Keep only complete values. Closing a truncated string or visual can
    // make unfinished content look valid to a downstream schema.
    if (stack.length === 1 && !inString && !escaped) {
      try {
        const closed = str + "}";
        JSON.parse(closed);
        return closed;
      } catch {
        // An incomplete final field can still follow a complete object prefix.
      }
    }
    return lastTopLevelComma < 0 ? str : str.slice(0, lastTopLevelComma) + "}";
  }

  let repaired = str;
  if (inString) {
    repaired += '"';
  }

  while (stack.length > 0) {
    const open = stack.pop();
    if (open === "{") {
      repaired += "}";
    } else if (open === "[") {
      repaired += "]";
    }
  }

  return repaired;
}

/**
 * Prepares and repairs a raw JSON string from an LLM.
 */
export function repairJsonString(rawText: string, { completeObjectFieldsOnly = false } = {}): string {
  let clean = rawText.trim();

  // 1. Strip Markdown fence blocks if present
  clean = clean.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();

  try {
    JSON.parse(clean);
    return clean;
  } catch {
    // Only repair syntax after the original JSON fails to parse.
  }

  // 2. Escape backslashes for LaTeX/invalid escapes
  clean = escapeBackslashesInJsonString(clean);

  // 3. Escape raw newlines within JSON strings
  clean = escapeRawNewlinesInStrings(clean);

  // 4. Remove trailing commas before closing braces/brackets
  clean = clean.replace(/"(?:[^"\\]|\\[\s\S])*"|,(\s*[\]}])/g, (match, closing: string | undefined) => closing ?? match);

  // 5. Close any truncated JSON brackets/braces
  clean = forceCloseJson(clean, completeObjectFieldsOnly);

  return clean;
}

/**
 * Safely parses and validates a JSON string using the provided Zod schema.
 * Returns an object with the success status, validated data, or parsing error details.
 */
export function safeParseJson<T>(
  rawText: string,
  schema: z.ZodType<T>
): { success: true; data: T } | { success: false; error: Error; rawText: string } {
  const repaired = repairJsonString(rawText);
  try {
    const parsed = JSON.parse(repaired);
    const validated = schema.parse(parsed);
    return { success: true, data: validated };
  } catch (err: any) {
    return {
      success: false,
      error: err instanceof Error ? err : new Error(String(err)),
      rawText: rawText,
    };
  }
}
