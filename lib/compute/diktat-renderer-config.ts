function rendererBase(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      return undefined;
    }
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

export function diktatRendererConfig(env: Record<string, string | undefined> = process.env) {
  const base = rendererBase(env.DIKTAT_RENDERER_URL);
  if (!base) return undefined;
  const usesFly = base === rendererBase(env.FLY_BROWSER_URL);
  const secret = usesFly ? env.FLY_BROWSER_SECRET : env.DIKTAT_RENDERER_SECRET;
  if (!secret?.trim()) return undefined;
  return { url: `${base}/render`, secret };
}
