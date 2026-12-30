import { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { clientIp, errorResponse, jsonResponse, optionsResponse } from "@/lib/bot-api/http";
import {
  countPendingSuggestions,
  enforceSubmitRateLimit,
  pendingCapReached,
} from "@/lib/bot-api/rate-limit";
import {
  findDuplicateEvent,
  findDuplicateSuggestion,
  parseBotSubmission,
  publicSubmissionReceipt,
  submissionInsertRow,
  type BotSubmissionInput,
  type ExistingEventMatch,
  type PendingSuggestionMatch,
} from "@/lib/bot-api/submit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 20_000;

export function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return errorResponse(415, "Send the event as JSON with Content-Type: application/json.");
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return errorResponse(413, "Submission is too large.");
  }

  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    return errorResponse(400, "Request body must be valid JSON.");
  }

  const parsed = parseBotSubmission(body);
  if (!parsed.ok) {
    return errorResponse(400, parsed.error, parsed.field ? { field: parsed.field } : {});
  }

  let supabase;
  try {
    supabase = createServiceClient();
  } catch {
    return errorResponse(
      503,
      "Event submission is not available on this deployment yet."
    );
  }

  try {
    const rate = await enforceSubmitRateLimit(supabase, clientIp(request));
    if (!rate.ok) {
      return errorResponse(429, rate.error, {}, { "Retry-After": String(rate.retry_after_seconds) });
    }

    const pendingCount = await countPendingSuggestions(supabase);
    if (pendingCapReached(pendingCount)) {
      return errorResponse(
        429,
        "The review queue is full right now. Please try again later."
      );
    }

    const duplicateSuggestion = await findPendingDuplicate(supabase, parsed.value);
    if (duplicateSuggestion) {
      return errorResponse(409, "This event is already waiting for review.", {
        duplicate: "pending_suggestion",
      });
    }

    const duplicateEvent = await findPublishedDuplicate(supabase, parsed.value);
    if (duplicateEvent) {
      return errorResponse(409, "This event is already listed on Cool Kids.", {
        duplicate: "existing_event",
      });
    }

    const row = submissionInsertRow(parsed.value);
    const { data, error } = await supabase
      .from("event_suggestions")
      .insert(row)
      .select("id, status")
      .single();

    if (error || !data?.id) {
      console.error("[bot-submit] Insert failed:", error?.message);
      return errorResponse(503, "Could not save this submission. Please try again later.");
    }

    if (data.status !== "pending") {
      console.error("[bot-submit] Inserted row was not pending");
      return errorResponse(500, "Submission was saved in an unexpected state.");
    }

    return jsonResponse(publicSubmissionReceipt(data.id), 202, {
      "Cache-Control": "no-store",
    });
  } catch (err) {
    console.error("[bot-submit] Unexpected error:", {
      message: err instanceof Error ? err.message : String(err),
      status: typeof err === "object" && err && "status" in err ? (err as { status?: unknown }).status : undefined,
      code: typeof err === "object" && err && "code" in err ? (err as { code?: unknown }).code : undefined,
    });
    return errorResponse(503, "Could not save this submission. Please try again later.");
  }
}

async function findPendingDuplicate(
  supabase: ReturnType<typeof createServiceClient>,
  input: BotSubmissionInput
) {
  const { data, error } = await supabase
    .from("event_suggestions")
    .select("id, event_name, event_date, event_url, venue_name, status")
    .eq("status", "pending")
    .limit(500);

  if (error) {
    throw new Error(error.message);
  }

  return findDuplicateSuggestion(input, (data ?? []) as PendingSuggestionMatch[]);
}

async function findPublishedDuplicate(
  supabase: ReturnType<typeof createServiceClient>,
  input: BotSubmissionInput
) {
  const { data, error } = await supabase
    .from("events")
    .select("id, name, start_date, source_url, venue:venues(name)")
    .eq("status", "published")
    .eq("start_date", input.event_date)
    .limit(500);

  if (error) {
    throw new Error(error.message);
  }

  const events: ExistingEventMatch[] = (data ?? []).map((row) => {
    const venue = Array.isArray(row.venue) ? row.venue[0] : row.venue;
    return {
      id: row.id as string,
      name: row.name as string,
      start_date: row.start_date as string,
      source_url: (row.source_url as string | null) ?? null,
      venue_name: venue && typeof venue === "object" && "name" in venue ? String(venue.name) : null,
    };
  });

  const byUrl = await supabase
    .from("events")
    .select("id, name, start_date, source_url, venue:venues(name)")
    .eq("status", "published")
    .eq("source_url", input.source_url)
    .limit(20);

  if (byUrl.error) {
    throw new Error(byUrl.error.message);
  }

  for (const row of byUrl.data ?? []) {
    const venue = Array.isArray(row.venue) ? row.venue[0] : row.venue;
    events.push({
      id: row.id as string,
      name: row.name as string,
      start_date: row.start_date as string,
      source_url: (row.source_url as string | null) ?? null,
      venue_name: venue && typeof venue === "object" && "name" in venue ? String(venue.name) : null,
    });
  }

  return findDuplicateEvent(input, events);
}
