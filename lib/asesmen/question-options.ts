export function redactQuestionAnswerKeys(options: unknown): unknown[] {
  if (!Array.isArray(options)) return [];
  return options.map((option) => {
    if (!option || typeof option !== "object" || Array.isArray(option)) return option;
    const value = option as Record<string, unknown>;
    const { isCorrect: _isCorrect, correct: _correct, answer: _answer, ...safe } = value;
    return safe;
  });
}

export function publicQuizOptionTexts(value: unknown): string[] {
  const options = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? (() => {
          try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];

  return options
    .map((option) => {
      if (typeof option === "string") return option;
      if (!option || typeof option !== "object" || Array.isArray(option)) return null;
      const record = option as Record<string, unknown>;
      for (const key of ["text", "label", "value", "content"]) {
        if (typeof record[key] === "string") return record[key];
      }
      return null;
    })
    .filter((option): option is string => option !== null);
}
