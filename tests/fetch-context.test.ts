import { describe, expect, it, vi } from "vitest";
import { createVenueFetchContext } from "@/scrapers/fetch-context";
import { jsonldStrategy } from "@/scrapers/strategies/jsonld-strategy";
import { htmlStrategy } from "@/scrapers/strategies/html-strategy";
import { rssStrategy } from "@/scrapers/strategies/rss-strategy";

describe("single-fetch HTML reuse", () => {
  it("downloads the venue page once and reuses it across strategies", async () => {
    const html = `
      <html>
        <head>
          <link rel="alternate" type="application/rss+xml" href="https://venue.example/events.xml" />
          <script type="application/ld+json">
            {"@type":"Event","name":"Garden Day","startDate":"2026-05-01"}
          </script>
        </head>
        <body><h2>Garden Day</h2><p>May 1, 2026</p></body>
      </html>
    `;

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://venue.example/events") {
        return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      }
      if (url === "https://venue.example/events.xml") {
        return new Response("<rss><channel></channel></rss>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        });
      }
      return new Response("missing", { status: 404 });
    });

    const context = createVenueFetchContext("https://venue.example/events", fetchImpl as unknown as typeof fetch);
    const config = {
      venue_id: "venue-1",
      venue_name: "Example Venue",
      scrape_url: "https://venue.example/events",
      scrape_method: "manual" as const,
      default_categories: ["garden"],
    };

    const jsonld = await jsonldStrategy.scrape(config, context);
    const rss = await rssStrategy.scrape(config, context);
    const page = await htmlStrategy.scrape(config, context);

    expect(jsonld.events[0]?.name).toBe("Garden Day");
    expect(rss.events).toEqual([]);
    expect(page.error).toBeNull();

    const venuePageFetches = fetchImpl.mock.calls.filter((call) => String(call[0]) === "https://venue.example/events");
    expect(venuePageFetches).toHaveLength(1);
    expect(context.fetchCount).toBe(2);
  });
});
