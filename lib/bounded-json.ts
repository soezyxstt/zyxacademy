export async function readBoundedJson(request: Request, maxBytes: number): Promise<
  { status: "parsed"; value: unknown } | { status: "invalid" | "size" }
> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) return { status: "size" };
  if (!request.body) return { status: "invalid" };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return { status: "size" };
      }
      chunks.push(part.value);
    }
  } catch {
    return { status: "invalid" };
  } finally {
    reader.releaseLock();
  }
  try {
    return { status: "parsed", value: JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) };
  } catch {
    return { status: "invalid" };
  }
}
