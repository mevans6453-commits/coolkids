import { afterEach, describe, expect, it } from "vitest";
import { canUsePlaywright, isVercelRuntime } from "@/scrapers/runtime-env";
import { playwrightStrategy, extractEventsFromRenderedDom } from "@/scrapers/strategies/playwright-strategy";
import { createVenueFetchContext } from "@/scrapers/fetch-context";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("Playwright strategy guards", () => {
  it("skips on Vercel serverless", () => {
    process.env.VERCEL = "1";
    delete process.env.GITHUB_ACTIONS;
    expect(isVercelRuntime()).toBe(true);
    expect(canUsePlaywright()).toBe(false);
    expect(playwrightStrategy.canAttempt("https://venue.example/events")).toBe(false);
  });

  it("skips when NEXT_RUNTIME is set", () => {
    delete process.env.VERCEL;
    process.env.NEXT_RUNTIME = "nodejs";
    expect(playwrightStrategy.canAttempt("https://venue.example/events")).toBe(false);
  });

  it("allows CLI / GitHub Actions environments", () => {
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_RUNTIME;
    delete process.env.COOLKIDS_DISABLE_PLAYWRIGHT;
    expect(canUsePlaywright()).toBe(true);
    expect(playwrightStrategy.canAttempt("https://venue.example/events")).toBe(true);
  });

  it("returns no events when scrape is invoked on Vercel", async () => {
    process.env.VERCEL = "1";
    const result = await playwrightStrategy.scrape({
      venue_id: "venue-1",
      venue_name: "Example Venue",
      scrape_url: "https://venue.example/events",
      scrape_method: "manual",
      default_categories: ["arts"],
    });
    expect(result.events).toEqual([]);
    expect(result.error).toBeNull();
  });
});

describe("Playwright rendered DOM reuse", () => {
  it("extracts JSON-LD from rendered HTML before HTML fallback", async () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {"@type":"Event","name":"Night Hike","startDate":"2026-06-12"}
          </script>
        </head>
        <body><h2>Night Hike</h2><p>June 12, 2026</p></body>
      </html>
    `;
    const context = createVenueFetchContext("https://venue.example/events");
    context.setRenderedPage(html, "https://venue.example/events");
    const events = await extractEventsFromRenderedDom(
      html,
      "https://venue.example/events",
      {
        venue_id: "venue-1",
        venue_name: "Example Venue",
        scrape_url: "https://venue.example/events",
        scrape_method: "manual",
        default_categories: ["outdoor"],
      },
      context
    );
    expect(events[0]?.name).toBe("Night Hike");
    expect(events[0]?.start_date).toBe("2026-06-12");
  });
});
