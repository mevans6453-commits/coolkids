/**
 * Widget / public-JSON strategy for calendars that do not appear in HTML.
 * Covers NPS park calendars and EventCalendarApp embeds such as The Mill on Etowah.
 */

import type { VenueFetchContext } from "../fetch-context";
import { createVenueFetchContext } from "../fetch-context";
import {
  discoverEventCalendarApp,
  fetchEventCalendarAppEvents,
  fetchNpsCalendarEvents,
  npsParkCodeFromUrl,
} from "../calendar-feeds";
import type { ScrapeStrategy, StrategyResult } from "./types";

export const widgetStrategy: ScrapeStrategy = {
  name: "widget",

  canAttempt: () => true,

  async scrape(config, context): Promise<StrategyResult> {
    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const parkCode = npsParkCodeFromUrl(config.scrape_url);
      if (parkCode) {
        const events = await fetchNpsCalendarEvents(parkCode, config.default_categories, (url, accept) =>
          ctx.fetchUrl(url, accept)
        );
        if (events.length > 0) return { events, error: null };
      }

      const page = await ctx.getPage();
      if (page.ok && page.text) {
        const widget = discoverEventCalendarApp(page.text);
        if (widget) {
          const events = await fetchEventCalendarAppEvents(
            widget.calendarId,
            widget.widgetUuid,
            config.default_categories,
            (url, accept) => ctx.fetchUrl(url, accept),
            config.scrape_url
          );
          if (events.length > 0) return { events, error: null };
        }
      }

      return { events: [], error: page.ok ? null : page.error };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

export type { VenueFetchContext };
