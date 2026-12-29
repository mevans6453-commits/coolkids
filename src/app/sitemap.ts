import type { MetadataRoute } from "next";
import { fetchAllPublicEvents } from "@/lib/events-query";
import { eventPath } from "@/lib/event-slug";
import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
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

  const staticEntries: MetadataRoute.Sitemap = pages.map((path) => ({
    url: `${SITE_URL}${path || "/"}`,
    lastModified: now,
    changeFrequency: path === "" || path === "/events" || path === "/this-weekend" ? "daily" : "weekly",
    priority: path === "" ? 1 : 0.7,
  }));

  // About 2,500 events is well under the 50,000 URL sitemap limit.
  // fetchAllPublicEvents pages through Supabase's 1,000-row cap.
  const events = await fetchAllPublicEvents();
  const eventEntries: MetadataRoute.Sitemap = events.map((event) => ({
    url: `${SITE_URL}${eventPath(event)}`,
    lastModified: event.updated_at ? new Date(event.updated_at) : now,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  return [...staticEntries, ...eventEntries];
}
