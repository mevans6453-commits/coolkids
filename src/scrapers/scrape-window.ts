/**
 * Shared scrape date window.
 *
 * Past events are kept on purpose. Recently ended events (last 60 days)
 * are saved so a late scrape still records the season that just finished.
 */

import { addDaysYmd, todayInNewYork } from "./timezone";

export const PAST_EVENT_LOOKBACK_DAYS = 60;
export const FUTURE_EVENT_WINDOW_DAYS = 180;

export function scrapeDateWindow(now: Date = new Date()): { start: string; end: string } {
  const today = todayInNewYork(now);
  return {
    start: addDaysYmd(today, -PAST_EVENT_LOOKBACK_DAYS),
    end: addDaysYmd(today, FUTURE_EVENT_WINDOW_DAYS),
  };
}

export function isRecentlyEndedOrUpcoming(endDate: string, now: Date = new Date()): boolean {
  return endDate >= scrapeDateWindow(now).start;
}
