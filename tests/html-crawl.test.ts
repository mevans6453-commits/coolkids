import { describe, expect, it, vi } from "vitest";
import { createVenueFetchContext, normalizeCrawlUrl } from "@/scrapers/fetch-context";
import { htmlStrategy } from "@/scrapers/strategies/html-strategy";
import { venueTimeoutMs } from "@/scrapers/runtime-env";

describe("HTML crawl URL normalization", () => {
  it("strips hashes and trailing slashes", () => {
    expect(normalizeCrawlUrl("https://parks.example/events/#top")).toBe("https://parks.example/events");
    expect(normalizeCrawlUrl("https://parks.example/events/")).toBe("https://parks.example/events");
  });
});

describe("HTML sub-page crawl guards", () => {
  it("stops a two-page event-link loop with bounded fetches", async () => {
    const pages: Record<string, string> = {
      "https://parks.example/events": `
        <html><body>
          <a href="https://parks.example/events/alpha">Alpha</a>
          <a href="https://parks.example/events/beta/">Beta</a>
          <a href="https://parks.example/events/#calendar">Calendar</a>
        </body></html>
      `,
      "https://parks.example/events/alpha": `
        <html><body>
          <a href="https://parks.example/events/beta">Beta</a>
          <a href="https://parks.example/events">Back</a>
        </body></html>
      `,
      "https://parks.example/events/beta": `
        <html><body>
          <a href="https://parks.example/events/alpha#details">Alpha</a>
          <a href="https://parks.example/events/">Index</a>
        </body></html>
      `,
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = normalizeCrawlUrl(String(input));
      const html = pages[url];
      if (!html) return new Response("missing", { status: 404 });
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    });

    const context = createVenueFetchContext(
      "https://parks.example/events",
      fetchImpl as unknown as typeof fetch
    );

    const scrape = htmlStrategy.scrape(
      {
        venue_id: "parks-1",
        venue_name: "Cherokee County Parks & Recreation",
        scrape_url: "https://parks.example/events",
        scrape_method: "manual",
        default_categories: ["park"],
      },
      context
    );

    const result = await Promise.race([
      scrape,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("HTML crawl loop was not bounded")), 3000)
      ),
    ]);

    expect(result.error).toBeNull();
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(3);
    expect(context.htmlFetchCount).toBeLessThanOrEqual(15);
    expect(context.fetchCount).toBeLessThanOrEqual(3);
  });
});

describe("per-venue scrape timeout", () => {
  it("uses 90s on Vercel and 180s when Playwright can run", () => {
    const original = { ...process.env };
    try {
      delete process.env.SCRAPE_VENUE_TIMEOUT_MS;
      process.env.VERCEL = "1";
      expect(venueTimeoutMs()).toBe(90_000);

      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.NEXT_RUNTIME;
      delete process.env.COOLKIDS_DISABLE_PLAYWRIGHT;
      expect(venueTimeoutMs()).toBe(180_000);
    } finally {
      process.env = original;
    }
  });
});
