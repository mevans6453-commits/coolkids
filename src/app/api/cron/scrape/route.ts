/**
 * API Route: /api/cron/scrape
 *
 * Automated scraping endpoint called by Vercel Cron.
 * Authenticates via Authorization: Bearer ${CRON_SECRET}.
 *
 * Strategy:
 * - Rotates through active venues in least-recently-scraped order
 * - Same rotation on weekdays and Sundays
 * - Free strategies only (tribe, jsonld, ical, rss, html)
 * - Playwright and the optional LLM fallback run only in GitHub Actions / CLI
 *
 * Usage:
 *   GET /api/cron/scrape (triggered by Vercel Cron with Authorization header)
 */

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { runScrapeAll } from "@/scrapers/scrape-engine";
import { verifyCronAuth } from "@/lib/cron-auth";
import { latestScrapeByVenue, pickLeastRecentlyScrapedVenues } from "@/lib/cron-rotation";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 60; // Free tier max
export const dynamic = "force-dynamic";

const BATCH_SIZE = 10; // Venues per cron run — keeps within 60s timeout

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 }
    );
  }

  if (!verifyCronAuth(request)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const supabase = createServiceClient();

    // Get all active venues with scrape URLs
    const { data: venues } = await supabase
      .from("venues")
      .select("id, name, preferred_strategy")
      .eq("is_active", true)
      .not("scrape_url", "is", null);

    if (!venues || venues.length === 0) {
      return NextResponse.json({ message: "No venues to scrape", events_found: 0 });
    }

    const venueIds = venues.map((v) => v.id);
    const { data: runs } = await supabase
      .from("scrape_runs")
      .select("venue_id, run_date")
      .in("venue_id", venueIds)
      .order("run_date", { ascending: false });

    const lastScrapedAt = latestScrapeByVenue(runs || []);
    const venuesToScrape = pickLeastRecentlyScrapedVenues(venues, lastScrapedAt, BATCH_SIZE);

    if (venuesToScrape.length === 0) {
      return NextResponse.json({ message: "No venues in today's batch" });
    }

    console.log(`[Cron] Scraping batch: ${venuesToScrape.length} least-recently-scraped venues`);

    const summary = await runScrapeAll(venuesToScrape.map((v) => v.id), false);

    // Auto-revalidate public pages
    revalidatePath("/", "layout");

    return NextResponse.json({
      success: true,
      rotation: "least-recently-scraped",
      venues_scraped: summary.total_venues,
      events_found: summary.events_found,
      events_saved: summary.events_saved,
      successful: summary.successful,
      failed: summary.failed,
      results: summary.results.map(r => ({
        venue: r.venue_name,
        strategy: r.strategy_used,
        events: r.events_found,
        saved: r.events_saved,
      })),
    });
  } catch (err) {
    console.error("[Cron Scrape] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
