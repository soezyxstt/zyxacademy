import type { MetadataRoute } from "next";
import { getSiteBaseUrl } from "../lib/site";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getSiteBaseUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/api",
        "/dashboard",
        "/tutor",
        "/courses",
        "/calendar",
        "/discussions",
        "/leaderboard",
        "/achievements",
        "/feedback",
        "/pet",
        "/profile",
        "/settings",
        "/students",
        "/sign-in",
        "/sign-up",
        "/sign-out",
        "/forms-playground",
        "/demo",
        "/id/demo",
        "/en/demo",
        "/visual-fixtures",
        "/authoring-verification",
        "/offline",
        "/coding",
        "/mcp",
        "/unsubscribe",
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
