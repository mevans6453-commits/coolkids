export type RotatableVenue = {
  id: string;
  name: string;
};

/**
 * Pick the next batch of venues in least-recently-scraped order.
 * Venues that have never been scraped come first, then oldest last-run.
 */
export function pickLeastRecentlyScrapedVenues<T extends RotatableVenue>(
  venues: T[],
  lastScrapedAt: Map<string, string | null | undefined>,
  batchSize: number
): T[] {
  return [...venues]
    .sort((a, b) => {
      const aTime = lastScrapedAt.get(a.id) || "";
      const bTime = lastScrapedAt.get(b.id) || "";
      if (aTime === bTime) return a.name.localeCompare(b.name);
      if (!aTime) return -1;
      if (!bTime) return 1;
      return aTime.localeCompare(bTime);
    })
    .slice(0, batchSize);
}

/** Build a venue_id → latest run_date map from scrape_runs rows (newest first). */
export function latestScrapeByVenue(
  runs: Array<{ venue_id: string; run_date: string }>
): Map<string, string> {
  const latest = new Map<string, string>();
  for (const run of runs) {
    if (!latest.has(run.venue_id)) {
      latest.set(run.venue_id, run.run_date);
    }
  }
  return latest;
}
