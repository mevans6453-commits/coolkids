import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: [
        "/",
        "/llms.txt",
        "/openapi.json",
        "/api/v1/events",
        "/api/v1/events/submit",
      ],
      disallow: ["/admin", "/api"],
    },
    sitemap: "https://cool-kids.io/sitemap.xml",
    host: "https://cool-kids.io",
  };
}
