import { describe, expect, it } from "vitest";
import { ALL_STRATEGIES, getStrategy, isPaidStrategy, PAID_STRATEGY_NAMES } from "@/scrapers/strategies";

describe("active scraper strategies", () => {
  it("tries free structured feeds before the HTML fallback", () => {
    expect(ALL_STRATEGIES.map((s) => s.name)).toEqual([
      "tribe",
      "jsonld",
      "ical",
      "rss",
      "widget",
      "html",
      "playwright",
      "llm-fallback",
    ]);
  });

  it("does not resolve paid strategies for preferred_strategy lookups", () => {
    for (const name of PAID_STRATEGY_NAMES) {
      expect(getStrategy(name)).toBeUndefined();
      expect(isPaidStrategy(name)).toBe(true);
    }
    expect(getStrategy("html")?.name).toBe("html");
    expect(getStrategy("tribe")?.name).toBe("tribe");
    expect(isPaidStrategy("html")).toBe(false);
  });
});
