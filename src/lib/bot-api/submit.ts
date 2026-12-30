import { todayInNewYork } from "@/scrapers/timezone";
import { BOT_PLACEHOLDER_EMAIL } from "./constants";
import {
  isIsoDate,
  normalizeHttpUrl,
  normalizeName,
  sanitizeEmail,
  sanitizeMultiline,
  sanitizeText,
} from "./sanitize";

export type BotSubmissionInput = {
  event_name: string;
  venue_name: string;
  event_date: string;
  event_time: string | null;
  cost: string | null;
  description: string | null;
  source_url: string;
  contact_email: string | null;
};

export type ExistingEventMatch = {
  id: string;
  name: string;
  start_date: string;
  source_url: string | null;
  venue_name?: string | null;
};

export type PendingSuggestionMatch = {
  id: string;
  event_name: string;
  event_date: string | null;
  event_url: string | null;
  venue_name: string | null;
  status: string | null;
};

export function parseBotSubmission(
  body: unknown,
  today: string = todayInNewYork()
): { ok: true; value: BotSubmissionInput } | { ok: false; error: string; field?: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Send a JSON object with the event details." };
  }

  const input = body as Record<string, unknown>;
  if ("status" in input && input.status != null && input.status !== "pending") {
    return {
      ok: false,
      field: "status",
      error: "Submissions are always saved as pending and cannot be published through this API.",
    };
  }

  const eventName = sanitizeText(input.event_name ?? input.name, 200);
  if (eventName.length < 3) {
    return { ok: false, field: "event_name", error: "event_name is required and must be at least 3 characters." };
  }

  const venueName = sanitizeText(input.venue_name ?? input.venue, 200);
  if (venueName.length < 2) {
    return { ok: false, field: "venue_name", error: "venue_name is required." };
  }

  const eventDate = sanitizeText(input.event_date ?? input.date ?? input.start_date, 10);
  if (!isIsoDate(eventDate)) {
    return { ok: false, field: "event_date", error: "event_date is required and must use YYYY-MM-DD." };
  }
  if (eventDate < today) {
    return { ok: false, field: "event_date", error: "event_date cannot be in the past." };
  }

  const sourceUrl = normalizeHttpUrl(input.source_url ?? input.event_url ?? input.url);
  if (!sourceUrl) {
    return {
      ok: false,
      field: "source_url",
      error: "source_url is required and must be an http or https link.",
    };
  }

  const contactRaw = input.contact_email ?? input.email ?? input.suggested_by_email;
  let contactEmail: string | null = null;
  if (contactRaw != null && String(contactRaw).trim() !== "") {
    contactEmail = sanitizeEmail(contactRaw);
    if (!contactEmail) {
      return { ok: false, field: "contact_email", error: "contact_email must be a valid email address." };
    }
  }

  return {
    ok: true,
    value: {
      event_name: eventName,
      venue_name: venueName,
      event_date: eventDate,
      event_time: sanitizeText(input.event_time ?? input.time, 80) || null,
      cost: sanitizeText(input.cost, 80) || null,
      description: sanitizeMultiline(input.description, 2000) || null,
      source_url: sourceUrl,
      contact_email: contactEmail,
    },
  };
}

export function submissionInsertRow(input: BotSubmissionInput) {
  return {
    event_name: input.event_name,
    venue_name: input.venue_name,
    venue_id: null,
    event_date: input.event_date,
    event_time: input.event_time,
    cost: input.cost,
    description: input.description,
    event_url: input.source_url,
    suggested_by_email: input.contact_email || BOT_PLACEHOLDER_EMAIL,
    suggested_by_user_id: null,
    status: "pending" as const,
  };
}

export function publicSubmissionReceipt(id: string) {
  return {
    ok: true as const,
    status: "pending" as const,
    id,
    message:
      "Thanks. This event is waiting for review and is not published. A person will approve it before it appears on Cool Kids.",
  };
}

function sameUrl(a: string | null | undefined, b: string): boolean {
  if (!a) return false;
  const left = normalizeHttpUrl(a);
  return Boolean(left && left === b);
}

export function findDuplicateSuggestion(
  input: BotSubmissionInput,
  pending: PendingSuggestionMatch[]
): PendingSuggestionMatch | null {
  const name = normalizeName(input.event_name);
  const venue = normalizeName(input.venue_name);

  return (
    pending.find((row) => {
      if (row.status && row.status !== "pending") return false;
      if (sameUrl(row.event_url, input.source_url)) return true;
      if (row.event_date !== input.event_date) return false;
      if (normalizeName(row.event_name) !== name) return false;
      if (row.venue_name && normalizeName(row.venue_name) !== venue) return false;
      return true;
    }) ?? null
  );
}

export function findDuplicateEvent(
  input: BotSubmissionInput,
  events: ExistingEventMatch[]
): ExistingEventMatch | null {
  const name = normalizeName(input.event_name);
  const venue = normalizeName(input.venue_name);

  return (
    events.find((row) => {
      if (sameUrl(row.source_url, input.source_url) && row.start_date === input.event_date) {
        return true;
      }
      if (row.start_date !== input.event_date) return false;
      if (normalizeName(row.name) !== name) return false;
      if (row.venue_name && normalizeName(row.venue_name) !== venue) return false;
      return true;
    }) ?? null
  );
}
