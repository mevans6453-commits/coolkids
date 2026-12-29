import type { MetadataRoute } from "next";

const BASE = "https://cool-kids.io";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages = [
    "",
    "/this-weekend",
    "/events",
    "/venues",
    "/suggest",
    "/suggest/venue",
    "/suggest/event",
    "/subscribe",
  ];

  return pages.map((path) => ({
    url: `${BASE}${path || "/"}`,
    lastModified: now,
    changeFrequency: path === "" || path === "/events" || path === "/this-weekend" ? "daily" : "weekly",
    priority: path === "" ? 1 : 0.7,
  }));
}
