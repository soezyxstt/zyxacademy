import { expect, test } from "bun:test";
import { desktopStagingDeepLink } from "@/lib/native/desktop-web-handoff";

test("staging links open the existing nightly protocol while excluding credentials and separate channels", () => {
  const staging = "https://staging.zyxacademy.com";
  expect(desktopStagingDeepLink(staging, "/courses/MA1101")).toBe("zyxacademy-nightly:///courses/MA1101");
  expect(desktopStagingDeepLink(staging, "/admin/ops")).toBe("zyxacademy-nightly:///admin/ops");
  for (const path of ["/download", "/sign-in?token=SECRET", "/api/private", "//external.test", "/courses/../admin", "/courses/%2f", "/courses/x?token=secret"]) {
    expect(desktopStagingDeepLink(staging, path)).toBe("zyxacademy-nightly:///dashboard");
  }
  expect(desktopStagingDeepLink("https://www.zyxacademy.com", "/dashboard")).toBeNull();
  expect(desktopStagingDeepLink("https://staging.zyxacademy.com.invalid.test", "/dashboard")).toBeNull();
});
