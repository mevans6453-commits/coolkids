import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BOT_PENDING_CAP,
  BOT_SUBMIT_DAILY_LIMIT,
  BOT_SUBMIT_HOURLY_LIMIT,
  BOT_SUBMIT_ROUTE,
} from "./constants";
import { throwSupabaseFailure } from "./errors";

export function hashClientIp(ip: string): string {
  return createHash("sha256").update(`coolkids-bot-api:${ip}`).digest("hex");
}

export function windowStartIso(hoursAgo: number, now: Date = new Date()): string {
  return new Date(now.getTime() - hoursAgo * 60 * 60 * 1000).toISOString();
}

export async function countRecentHits(
  supabase: SupabaseClient,
  ipHash: string,
  sinceIso: string
): Promise<number> {
  const { count, error, status, statusText } = await supabase
    .from("bot_api_hits")
    .select("id", { count: "exact", head: true })
    .eq("route", BOT_SUBMIT_ROUTE)
    .eq("ip_hash", ipHash)
    .gte("created_at", sinceIso);

  if (error) {
    throwSupabaseFailure("Rate-limit count failed", error, status, statusText);
  }
  return count ?? 0;
}

export async function recordHit(
  supabase: SupabaseClient,
  ipHash: string
): Promise<void> {
  const { error, status, statusText } = await supabase.from("bot_api_hits").insert({
    ip_hash: ipHash,
    route: BOT_SUBMIT_ROUTE,
  });
  if (error) {
    throwSupabaseFailure("Rate-limit insert failed", error, status, statusText);
  }
}

export async function enforceSubmitRateLimit(
  supabase: SupabaseClient,
  ip: string
): Promise<{ ok: true } | { ok: false; error: string; retry_after_seconds: number }> {
  const ipHash = hashClientIp(ip);
  const hourly = await countRecentHits(supabase, ipHash, windowStartIso(1));
  if (hourly >= BOT_SUBMIT_HOURLY_LIMIT) {
    return {
      ok: false,
      error: "Too many submissions from this network. Please try again later.",
      retry_after_seconds: 3600,
    };
  }

  const daily = await countRecentHits(supabase, ipHash, windowStartIso(24));
  if (daily >= BOT_SUBMIT_DAILY_LIMIT) {
    return {
      ok: false,
      error: "Daily submission limit reached for this network. Please try again tomorrow.",
      retry_after_seconds: 86400,
    };
  }

  await recordHit(supabase, ipHash);
  return { ok: true };
}

export async function countPendingSuggestions(supabase: SupabaseClient): Promise<number> {
  const { count, error, status, statusText } = await supabase
    .from("event_suggestions")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  if (error) {
    throwSupabaseFailure("Pending suggestion count failed", error, status, statusText);
  }
  return count ?? 0;
}

export function pendingCapReached(pendingCount: number): boolean {
  return pendingCount >= BOT_PENDING_CAP;
}
