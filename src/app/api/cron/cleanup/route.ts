/**
 * API Route: /api/cron/cleanup
 *
 * Removes past events older than 60 days, except events that still have
 * rows in user_event_interactions (stars, attendance, hides, reports).
 *
 * This route is intentionally NOT scheduled in vercel.json. Do not add a
 * cron entry until old-event deletion is separately approved.
 *
 * Usage:
 *   GET /api/cron/cleanup (Authorization: Bearer ${CRON_SECRET})
 */

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyCronAuth } from "@/lib/cron-auth";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

const DAYS_TO_KEEP = 60; // Keep past events for 60 days for potential reviews

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 }
    );
  }

  if (!verifyCronAuth(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createServiceClient();

    // Calculate cutoff date (60 days ago)
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - DAYS_TO_KEEP);
    const cutoffStr = cutoffDate.toISOString().split("T")[0];

    console.log(`[Cleanup] Removing unreferenced events that ended before ${cutoffStr}`);

    const { data: withEnd, error: errWithEnd } = await supabase
      .from("events")
      .select("id")
      .lt("end_date", cutoffStr)
      .not("end_date", "is", null);

    const { data: noEnd, error: errNoEnd } = await supabase
      .from("events")
      .select("id")
      .is("end_date", null)
      .lt("start_date", cutoffStr);

    if (errWithEnd || errNoEnd) {
      console.error("[Cleanup] Errors:", errWithEnd?.message, errNoEnd?.message);
    }

    const candidateIds = [...(withEnd || []), ...(noEnd || [])].map((row) => row.id);
    const referencedIds = await loadReferencedEventIds(supabase, candidateIds);
    const deletableIds = candidateIds.filter((id) => !referencedIds.has(id));

    let totalDeleted = 0;
    if (deletableIds.length > 0) {
      const { data: deleted, error: deleteError } = await supabase
        .from("events")
        .delete()
        .in("id", deletableIds)
        .select("id");

      if (deleteError) {
        console.error("[Cleanup] Delete error:", deleteError.message);
      }
      totalDeleted = deleted?.length || 0;
    }

    // Also clean up old scrape_runs (older than 90 days)
    const scrapeRunCutoff = new Date();
    scrapeRunCutoff.setDate(scrapeRunCutoff.getDate() - 90);
    const { data: deletedRuns } = await supabase
      .from("scrape_runs")
      .delete()
      .lt("run_date", scrapeRunCutoff.toISOString())
      .select("id");

    // Revalidate public pages
    revalidatePath("/", "layout");

    console.log(`[Cleanup] Removed ${totalDeleted} old events, kept ${referencedIds.size} referenced events, removed ${deletedRuns?.length || 0} old scrape runs`);

    return NextResponse.json({
      success: true,
      cutoff_date: cutoffStr,
      events_deleted: totalDeleted,
      events_kept_due_to_interactions: referencedIds.size,
      scrape_runs_deleted: deletedRuns?.length || 0,
    });
  } catch (err) {
    console.error("[Cleanup] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

async function loadReferencedEventIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  eventIds: string[]
): Promise<Set<string>> {
  const referenced = new Set<string>();
  if (eventIds.length === 0) return referenced;

  // Stay under typical PostgREST URL limits
  const chunkSize = 100;
  for (let i = 0; i < eventIds.length; i += chunkSize) {
    const chunk = eventIds.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from("user_event_interactions")
      .select("event_id")
      .in("event_id", chunk);

    if (error) {
      console.error("[Cleanup] Failed to load interactions:", error.message);
      // Fail closed: treat the chunk as referenced so we never cascade-delete user rows
      for (const id of chunk) referenced.add(id);
      continue;
    }

    for (const row of data || []) {
      referenced.add(row.event_id);
    }
  }

  return referenced;
}
