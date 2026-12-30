/**
 * API Route: /api/cron/cleanup
 *
 * Disabled. Past events must be kept, so this route never deletes events
 * or scrape runs. It stays in place so an accidental cron hit cannot
 * remove data.
 *
 * Usage:
 *   GET /api/cron/cleanup (Authorization: Bearer ${CRON_SECRET})
 */

import { NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron-auth";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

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

  console.log("[Cleanup] Disabled: past events and scrape runs are kept.");

  return NextResponse.json({
    success: true,
    disabled: true,
    events_deleted: 0,
    scrape_runs_deleted: 0,
    message: "Cleanup is disabled. Past events are kept.",
  });
}
