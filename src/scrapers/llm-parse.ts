/**
 * Parse Claude's JSON event list into ScrapedEvent objects.
 */

import type { ScrapedEvent } from "./base-scraper";
import { classifyEventType, extractAge, extractCost, extractDate, extractTime } from "./parse-utils";
import { currentYearInNewYork } from "./timezone";

export type LlmEventDraft = {
  name?: unknown;
  description?: unknown;
  start_date?: unknown;
  end_date?: unknown;
  start_time?: unknown;
  end_time?: unknown;
  cost?: unknown;
  source_url?: unknown;
};

export function extractJsonPayload(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.search(/[\[{]/);
  if (start === -1) throw new Error("LLM response did not contain JSON");
  return JSON.parse(candidate.slice(start));
}

export function parseLlmEvents(
  payload: unknown,
  defaultCategories: string[],
  pageUrl?: string
): ScrapedEvent[] {
  const rows = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { events?: unknown }).events)
      ? ((payload as { events: unknown[] }).events)
      : [];

  const events: ScrapedEvent[] = [];
  for (const row of rows) {
    const mapped = mapLlmEvent(row, defaultCategories, pageUrl);
    if (mapped) events.push(mapped);
  }
  return events;
}

export function mapLlmEvent(
  row: unknown,
  defaultCategories: string[],
  pageUrl?: string
): ScrapedEvent | null {
  if (!row || typeof row !== "object") return null;
  const item = row as LlmEventDraft;
  const name = String(item.name || "").trim();
  if (name.length < 3) return null;

  const year = currentYearInNewYork();
  const dateSource = [item.start_date, item.end_date, item.description].filter(Boolean).join(" ");
  const parsedDate = normalizeDate(item.start_date) || extractDate(String(dateSource), year);
  if (!parsedDate) return null;

  const startDate = typeof parsedDate === "string" ? parsedDate : parsedDate.start_date;
  const endDate =
    normalizeDate(item.end_date) ||
    (typeof parsedDate === "object" ? parsedDate.end_date : null);

  const timeInfo = extractTime(String(item.start_time || item.description || ""));
  const costInfo = extractCost(String(item.cost || item.description || ""));
  const description = item.description ? String(item.description).slice(0, 300) : null;

  return {
    name: name.slice(0, 200),
    description,
    start_date: startDate,
    end_date: endDate && endDate !== startDate ? endDate : null,
    start_time: normalizeTime(item.start_time) || timeInfo?.start_time || null,
    end_time: normalizeTime(item.end_time) || timeInfo?.end_time || null,
    cost: costInfo?.cost || (item.cost ? String(item.cost) : null),
    cost_min: costInfo?.cost_min ?? null,
    cost_max: costInfo?.cost_max ?? null,
    is_free: costInfo?.is_free || false,
    pricing_notes: costInfo?.pricing_notes ?? null,
    ...extractAge(`${name} ${description || ""}`),
    event_type: classifyEventType(name, description, startDate, endDate && endDate !== startDate ? endDate : null),
    categories: [...defaultCategories],
    source_url: item.source_url ? String(item.source_url) : pageUrl || null,
    image_url: null,
  };
}

function normalizeDate(value: unknown): string | null {
  if (!value) return null;
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = extractDate(text, currentYearInNewYork());
  return parsed?.start_date || null;
}

function normalizeTime(value: unknown): string | null {
  if (!value) return null;
  const text = String(value).trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) return text.slice(0, 5);
  return extractTime(text)?.start_time || null;
}
