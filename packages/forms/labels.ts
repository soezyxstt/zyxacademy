export function formChoiceLabel(value: string, labels?: Record<string, string>): string {
  return labels && Object.hasOwn(labels, value) && labels[value]?.trim() ? labels[value] : value;
}
