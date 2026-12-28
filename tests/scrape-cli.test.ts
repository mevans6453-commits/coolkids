import { describe, expect, it } from "vitest";
import { parseScrapeArgs } from "@/scrapers/scrape-cli";

describe("scrape CLI args", () => {
  it("parses tier, venue, dry-run, and detect flags", () => {
    expect(parseScrapeArgs(["--tier=cherokee", "--venue=hickory-flat-public-library", "--dry-run", "--detect"])).toEqual({
      tier: "cherokee",
      venue: "hickory-flat-public-library",
      dryRun: true,
      detect: true,
      help: false,
    });
  });

  it("defaults to the all tier", () => {
    expect(parseScrapeArgs([]).tier).toBe("all");
  });
});
