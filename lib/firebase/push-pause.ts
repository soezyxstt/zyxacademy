import { canUseBrowserPush } from "@/lib/native/runtime";

export const WEB_PUSH_PAUSE_KEY = "zyx_web_push_paused_v1";
export function isBrowserPushPaused(): boolean {
 try { return canUseBrowserPush() && window.localStorage.getItem(WEB_PUSH_PAUSE_KEY) === "true"; } catch { return false; }
}
export function resumeBrowserPush(): void {
 if (!canUseBrowserPush()) return;
 try { window.localStorage.removeItem(WEB_PUSH_PAUSE_KEY); } catch { /* browser storage unavailable */ }
}
