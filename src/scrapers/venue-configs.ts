/**
 * Build scrape configs from Supabase venues, overlaying optional code hints.
 * public.venues is the source of truth for scheduled and CLI scraping.
 */

import type { VenueConfig } from "./base-scraper";
import { getAllVenueConfigs } from "./venues";

export type DbVenueRow = {
  id: string;
  name: string;
  scrape_url: string | null;
  scrape_method: string | null;
  preferred_strategy: string | null;
  categories: string[] | null;
  county?: string | null;
  website?: string | null;
};

export function mergeVenueConfigs(
  dbVenues: DbVenueRow[],
  hints: VenueConfig[] = getAllVenueConfigs()
): VenueConfig[] {
  const hintsById = new Map(hints.map((hint) => [hint.venue_id, hint]));
  const configs: VenueConfig[] = [];

  for (const venue of dbVenues) {
    if (!venue.scrape_url) continue;
    const hint = hintsById.get(venue.id);
    configs.push({
      venue_id: venue.id,
      venue_name: venue.name,
      scrape_url: venue.scrape_url,
      scrape_method: ((venue.scrape_method || hint?.scrape_method || "manual") as VenueConfig["scrape_method"]),
      preferred_strategy: venue.preferred_strategy || null,
      default_categories:
        venue.categories && venue.categories.length > 0
          ? venue.categories
          : hint?.default_categories || [],
      parseEvents: hint?.parseEvents,
      county: venue.county || null,
      website: venue.website || null,
    });
  }

  return configs;
}

export function slugifyVenueName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function venueMatchesQuery(venue: { id: string; name: string }, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  if (venue.id.toLowerCase() === needle) return true;
  if (venue.name.toLowerCase() === needle) return true;
  return slugifyVenueName(venue.name) === needle;
}
