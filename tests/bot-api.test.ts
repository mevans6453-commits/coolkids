import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import { GET as getOpenApi } from "@/app/openapi.json/route";
import {
  buildFeedPayload,
} from "@/lib/bot-api/query-feed";
import {
  parseBotFeedFilters,
  toPublicFeedEvent,
} from "@/lib/bot-api/feed";
import {
  findDuplicateEvent,
  findDuplicateSuggestion,
  parseBotSubmission,
  publicSubmissionReceipt,
  submissionInsertRow,
} from "@/lib/bot-api/submit";
import { describeSupabaseFailure, formatSupabaseFailure } from "@/lib/bot-api/errors";
import { hashClientIp, pendingCapReached } from "@/lib/bot-api/rate-limit";
import { BOT_PENDING_CAP, BOT_PLACEHOLDER_EMAIL } from "@/lib/bot-api/constants";
import type { Event, Venue } from "@/lib/types";

const venue: Venue = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Tellus Science Museum",
  address: "100 Tellus Dr",
  city: "Cartersville",
  county: "Bartow",
  state: "GA",
  zip: "30120",
  website: "https://tellusmuseum.org",
  scrape_url: "https://tellusmuseum.org/events",
  scrape_method: "manual",
  preferred_strategy: "html",
  categories: ["science-stem"],
  phone: "770-000-0000",
  description: "Internal venue notes",
  latitude: 34.1,
  longitude: -84.8,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function sampleEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: "3f2b36e8-494d-4016-ad3d-6fc3a46d2c35",
    venue_id: venue.id,
    name: "Morning Handcrafters",
    description: "Crafts for kids",
    start_date: "2027-01-16",
    end_date: null,
    start_time: "10 AM",
    end_time: "11 AM",
    cost: "Free",
    cost_min: 0,
    cost_max: 0,
    is_free: true,
    age_range_min: 3,
    age_range_max: 8,
    categories: ["hands-on-art"],
    source_url: "https://tellusmuseum.org/events/handcrafters",
    image_url: null,
    pricing_notes: "Free with admission",
    event_type: "event",
    not_for_kids_reason: "should-not-leak",
    expected_attendance: 40,
    is_recurring: false,
    recurrence_rule: null,
    status: "published",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    venue,
    ...overrides,
  };
}

describe("bot feed filters", () => {
  it("defaults to upcoming events with a capped page size", () => {
    const parsed = parseBotFeedFilters(new URLSearchParams(), "2026-12-30");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters.from).toBe("2026-12-30");
    expect(parsed.filters.limit).toBe(25);
    expect(parsed.filters.page).toBe(1);
    expect(parsed.filters.includeHours).toBe(true);
    expect(parsed.filters.audience).toBe("kids");
  });

  it("accepts an explicit grown-ups audience and rejects unknown values", () => {
    const parsed = parseBotFeedFilters(new URLSearchParams("audience=grown-ups"), "2026-12-30");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters.audience).toBe("grown-ups");
    expect(parseBotFeedFilters(new URLSearchParams("audience=all"), "2026-12-30").ok).toBe(false);
    const category = parseBotFeedFilters(new URLSearchParams("audience=cool-parents&category=concerts"), "2026-12-30");
    expect(category.ok).toBe(true);
    if (category.ok) expect(category.filters.category).toBe("concerts");
    const coolParents = parseBotFeedFilters(new URLSearchParams("audience=cool-parents"), "2026-12-30");
    expect(coolParents.ok).toBe(true);
    if (coolParents.ok) expect(coolParents.filters.audience).toBe("grown-ups");
  });

  it("accepts city, venue, keyword, free, and date range filters", () => {
    const parsed = parseBotFeedFilters(
      new URLSearchParams("from=2027-01-01&to=2027-01-31&city=Canton&venue=Tellus&q=story&free=true&limit=10"),
      "2026-12-30"
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters).toMatchObject({
      from: "2027-01-01",
      to: "2027-01-31",
      city: "Canton",
      venue: "Tellus",
      keyword: "story",
      free: true,
      limit: 10,
    });
  });

  it("rejects oversized pages and inverted date ranges", () => {
    expect(parseBotFeedFilters(new URLSearchParams("limit=500"), "2026-12-30").ok).toBe(false);
    expect(parseBotFeedFilters(new URLSearchParams("from=2027-02-01&to=2027-01-01"), "2026-12-30").ok).toBe(false);
  });
});

describe("bot feed public payload", () => {
  it("includes the canonical cool-kids.io URL and omits private fields", () => {
    const publicEvent = toPublicFeedEvent(sampleEvent());
    expect(publicEvent?.url).toBe("https://cool-kids.io/events/morning-handcrafters-3f2b36e8");
    expect(publicEvent).not.toHaveProperty("not_for_kids_reason");
    expect(publicEvent).not.toHaveProperty("expected_attendance");
    expect(publicEvent).not.toHaveProperty("status");
    expect(publicEvent).not.toHaveProperty("created_at");
    expect(publicEvent?.venue).not.toHaveProperty("scrape_url");
    expect(publicEvent?.venue).not.toHaveProperty("phone");
    expect(publicEvent?.venue).not.toHaveProperty("preferred_strategy");
  });

  it("hides drafts, not-for-kids events, and inactive venues", () => {
    const payload = buildFeedPayload(
      [
        sampleEvent(),
        sampleEvent({ id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", status: "draft" }),
        sampleEvent({ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", event_type: "not_for_kids" }),
        sampleEvent({
          id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
          venue: { ...venue, is_active: false },
        }),
      ],
      {
        from: "2026-12-30",
        to: null,
        city: null,
        venue: null,
        keyword: null,
        free: false,
        includeHours: true,
        audience: "kids",
        page: 1,
        limit: 25,
      }
    );

    expect(payload.events).toHaveLength(1);
    expect(payload.events[0].name).toBe("Morning Handcrafters");
  });

  it("returns adult events only when audience is grown-ups", () => {
    const adult = sampleEvent({
      id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      name: "Trivia Night",
      event_type: "not_for_kids",
      not_for_kids_reason: "trivia",
    });
    const kidsPayload = buildFeedPayload(
      [sampleEvent(), adult],
      {
        from: "2026-12-30",
        to: null,
        city: null,
        venue: null,
        keyword: null,
        free: false,
        includeHours: true,
        audience: "kids",
        page: 1,
        limit: 25,
      }
    );
    const grownUpPayload = buildFeedPayload(
      [sampleEvent(), adult],
      {
        from: "2026-12-30",
        to: null,
        city: null,
        venue: null,
        keyword: null,
        free: false,
        includeHours: true,
        audience: "grown-ups",
        page: 1,
        limit: 25,
      }
    );

    expect(kidsPayload.events).toHaveLength(1);
    expect(grownUpPayload.events).toHaveLength(1);
    expect(grownUpPayload.events[0].name).toBe("Trivia Night");
    expect(grownUpPayload.events[0].url).toBe("https://cool-kids.io/grown-ups/trivia-night-bbbbbbbb");
    expect(grownUpPayload.events[0].event_type).toBe("not_for_kids");
  });

  it("includes concerts in both the kids feed and the Cool Parents feed", () => {
    const concert = sampleEvent({
      id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      name: "Matchbox Twenty - 30",
      event_type: "event",
      categories: ["music", "shows-performances"],
      not_for_kids_reason: null,
      description: "Arena concert",
    });
    const kidsPayload = buildFeedPayload([sampleEvent(), concert], {
      from: "2026-12-30",
      to: null,
      city: null,
      venue: null,
      keyword: null,
      free: false,
      includeHours: true,
      audience: "kids",
      page: 1,
      limit: 25,
    });
    const grownUpPayload = buildFeedPayload([sampleEvent(), concert], {
      from: "2026-12-30",
      to: null,
      city: null,
      venue: null,
      keyword: null,
      free: false,
      includeHours: true,
      audience: "grown-ups",
      page: 1,
      limit: 25,
    });

    expect(kidsPayload.events.map((event) => event.name)).toContain("Matchbox Twenty - 30");
    expect(grownUpPayload.events).toHaveLength(1);
    expect(grownUpPayload.events[0].name).toBe("Matchbox Twenty - 30");
    expect(grownUpPayload.events[0].url).toBe("https://cool-kids.io/grown-ups/matchbox-twenty-30-eeeeeeee");
  });

  it("honors category=music and category=concerts on the Cool Parents feed", () => {
    const concert = sampleEvent({
      id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      name: "Matchbox Twenty - 30",
      event_type: "event",
      categories: ["music", "shows-performances"],
      not_for_kids_reason: null,
      description: "Arena concert",
    });
    const trivia = sampleEvent({
      id: "ffffffff-ffff-ffff-ffff-ffffffffffff",
      name: "Trivia Night",
      event_type: "not_for_kids",
      categories: ["food"],
      not_for_kids_reason: "trivia",
    });
    const unfiltered = buildFeedPayload([concert, trivia], {
      from: "2026-12-30",
      to: null,
      city: null,
      venue: null,
      keyword: null,
      free: false,
      includeHours: true,
      audience: "grown-ups",
      page: 1,
      limit: 25,
    });
    const music = buildFeedPayload([concert, trivia], {
      from: "2026-12-30",
      to: null,
      city: null,
      venue: null,
      keyword: null,
      free: false,
      includeHours: true,
      audience: "grown-ups",
      category: "music",
      page: 1,
      limit: 25,
    });
    const concerts = buildFeedPayload([concert, trivia], {
      from: "2026-12-30",
      to: null,
      city: null,
      venue: null,
      keyword: null,
      free: false,
      includeHours: true,
      audience: "grown-ups",
      category: "concerts",
      page: 1,
      limit: 25,
    });

    expect(unfiltered.pagination.total).toBe(2);
    expect(music.pagination.total).toBe(1);
    expect(concerts.pagination.total).toBe(1);
    expect(concerts.events[0].name).toBe("Matchbox Twenty - 30");
  });

  it("paginates and can keep only free keyword matches", () => {
    const payload = buildFeedPayload(
      [
        sampleEvent(),
        sampleEvent({
          id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          name: "Paid Night Show",
          is_free: false,
          start_date: "2027-01-17",
        }),
      ],
      {
        from: "2026-12-30",
        to: null,
        city: null,
        venue: null,
        keyword: "handcrafters",
        free: true,
        includeHours: true,
        audience: "kids",
        page: 1,
        limit: 1,
      }
    );

    expect(payload.pagination.total).toBe(1);
    expect(payload.events[0].is_free).toBe(true);
  });
});

describe("bot submissions", () => {
  const valid = {
    event_name: "Saturday Storytime",
    venue_name: "Sequoyah Regional Library",
    event_date: "2027-01-16",
    source_url: "https://example.com/storytime",
    contact_email: "parent@example.com",
  };

  it("requires a source link and rejects past dates", () => {
    expect(parseBotSubmission({ ...valid, source_url: "" }, "2026-12-30").ok).toBe(false);
    expect(parseBotSubmission({ ...valid, event_date: "2026-12-01" }, "2026-12-30").ok).toBe(false);
    expect(parseBotSubmission({ ...valid, source_url: "javascript:alert(1)" }, "2026-12-30").ok).toBe(false);
  });

  it("always inserts pending rows and never returns contact details", () => {
    const parsed = parseBotSubmission(valid, "2026-12-30");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const row = submissionInsertRow(parsed.value);
    expect(row.status).toBe("pending");
    expect(row.suggested_by_email).toBe("parent@example.com");

    const receipt = publicSubmissionReceipt("sub-1");
    expect(receipt.status).toBe("pending");
    expect(JSON.stringify(receipt)).not.toContain("parent@example.com");
    expect(receipt).not.toHaveProperty("suggested_by_email");
    expect(receipt).not.toHaveProperty("contact_email");
  });

  it("uses a placeholder email when the agent omits contact details", () => {
    const parsed = parseBotSubmission({ ...valid, contact_email: undefined }, "2026-12-30");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(submissionInsertRow(parsed.value).suggested_by_email).toBe(BOT_PLACEHOLDER_EMAIL);
  });

  it("rejects attempts to publish through the API", () => {
    const parsed = parseBotSubmission({ ...valid, status: "approved" }, "2026-12-30");
    expect(parsed.ok).toBe(false);
  });

  it("detects duplicates against pending suggestions and existing events", () => {
    const parsed = parseBotSubmission(valid, "2026-12-30");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(
      findDuplicateSuggestion(parsed.value, [
        {
          id: "p1",
          event_name: "Saturday Storytime",
          event_date: "2027-01-16",
          event_url: "https://example.com/storytime",
          venue_name: "Sequoyah Regional Library",
          status: "pending",
        },
      ])
    ).not.toBeNull();

    expect(
      findDuplicateEvent(parsed.value, [
        {
          id: "e1",
          name: "Saturday Storytime",
          start_date: "2027-01-16",
          source_url: "https://other.example/storytime",
          venue_name: "Sequoyah Regional Library",
        },
      ])
    ).not.toBeNull();
  });
});

describe("bot abuse guards", () => {
  it("hashes IPs instead of storing them raw", () => {
    const hashed = hashClientIp("203.0.113.10");
    expect(hashed).toHaveLength(64);
    expect(hashed).not.toContain("203.0.113.10");
  });

  it("caps the pending review queue", () => {
    expect(pendingCapReached(BOT_PENDING_CAP - 1)).toBe(false);
    expect(pendingCapReached(BOT_PENDING_CAP)).toBe(true);
  });

  it("logs HTTP status and error code when a HEAD rate-limit check fails with an empty message", () => {
    const failure = describeSupabaseFailure({ message: "", code: "42501" }, 401, "Unauthorized");
    expect(failure).toMatchObject({
      status: 401,
      code: "42501",
      message: null,
    });
    expect(formatSupabaseFailure(failure)).toContain("HTTP 401");
    expect(formatSupabaseFailure(failure)).toContain("code 42501");
  });
});

describe("bot discovery", () => {
  it("lets crawlers reach the public feed and docs without opening other APIs", () => {
    const doc = robots();
    const rules = Array.isArray(doc.rules) ? doc.rules[0] : doc.rules;
    expect(rules.allow).toEqual(expect.arrayContaining([
      "/api/v1/events",
      "/api/v1/events/submit",
      "/openapi.json",
      "/llms.txt",
    ]));
    expect(rules.disallow).toEqual(expect.arrayContaining(["/api", "/admin"]));
  });

  it("documents both endpoints in llms.txt and OpenAPI", async () => {
    const llms = await getLlmsTxt().text();
    expect(llms).toContain("/api/v1/events");
    expect(llms).toContain("/api/v1/events/submit");
    expect(llms).toContain("/grown-ups");
    expect(llms).toContain("Cool Parents");
    expect(llms).toContain("audience=cool-parents");
    expect(llms).toContain("curl");

    const openapi = await getOpenApi().json();
    expect(openapi.paths["/api/v1/events"]).toBeTruthy();
    expect(openapi.paths["/api/v1/events/submit"]).toBeTruthy();
    const audienceParam = openapi.paths["/api/v1/events"].get.parameters.find(
      (param: { name: string }) => param.name === "audience"
    );
    expect(audienceParam).toBeTruthy();
  });
});
