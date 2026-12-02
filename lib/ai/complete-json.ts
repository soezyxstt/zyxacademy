/** Parse structured output without filling in an incomplete provider response. */
export function parseCompleteJson(response: {
  text?: string;
  finishReason?: string;
}): unknown {
  if (response.finishReason && !["stop", "completed"].includes(response.finishReason.toLowerCase())) {
    throw new Error("Provider did not complete the JSON response");
  }
  const text = response.text?.trim() ?? "";
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced?.[1] ?? text);
}
