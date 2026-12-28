/**
 * POST /api/events/flag-not-for-kids
 *
 * After a signed-in user records a not-for-kids report, this route counts
 * reports and flags the event once 3 distinct users have reported it.
 * Uses the service-role key so public clients no longer need UPDATE on events.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const REPORT_THRESHOLD = 3;

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const eventId = typeof body?.eventId === "string" ? body.eventId : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";

    if (!eventId || !reason) {
      return NextResponse.json({ error: "eventId and reason are required" }, { status: 400 });
    }

    const { data: ownReport } = await supabase
      .from("user_event_interactions")
      .select("id")
      .eq("user_id", user.id)
      .eq("event_id", eventId)
      .eq("interaction_type", "not_for_kids_report")
      .limit(1);

    if (!ownReport || ownReport.length === 0) {
      return NextResponse.json(
        { error: "You must report this event before it can be flagged" },
        { status: 403 }
      );
    }

    const service = createServiceClient();
    const { data: reports, error: countError } = await service
      .from("user_event_interactions")
      .select("user_id")
      .eq("event_id", eventId)
      .eq("interaction_type", "not_for_kids_report");

    if (countError) {
      return NextResponse.json({ error: countError.message }, { status: 500 });
    }

    const distinctReporters = new Set((reports || []).map((row) => row.user_id)).size;
    if (distinctReporters < REPORT_THRESHOLD) {
      return NextResponse.json({ flagged: false, reports: distinctReporters });
    }

    const { error: updateError } = await service
      .from("events")
      .update({ event_type: "not_for_kids", not_for_kids_reason: reason })
      .eq("id", eventId);

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({ flagged: true, reports: distinctReporters });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
