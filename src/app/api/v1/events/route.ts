import { NextRequest } from "next/server";
import { parseBotFeedFilters } from "@/lib/bot-api/feed";
import { errorResponse, jsonResponse, optionsResponse } from "@/lib/bot-api/http";
import {
  buildFeedPayload,
  createPublicReadClient,
  loadPublicFeedEvents,
} from "@/lib/bot-api/query-feed";

export const revalidate = 300;

export function OPTIONS() {
  return optionsResponse();
}

export async function GET(request: NextRequest) {
  const parsed = parseBotFeedFilters(request.nextUrl.searchParams);
  if (!parsed.ok) {
    return errorResponse(400, parsed.error);
  }

  try {
    const supabase = createPublicReadClient();
    const rows = await loadPublicFeedEvents(supabase, parsed.filters);
    const payload = buildFeedPayload(rows, parsed.filters);
    return jsonResponse(payload, 200, {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
    });
  } catch (err) {
    console.error("[bot-feed] Failed to load events:", err);
    return errorResponse(503, "Events are temporarily unavailable. Please try again later.");
  }
}
