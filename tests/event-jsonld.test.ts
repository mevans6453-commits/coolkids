import { describe, expect, it } from "vitest";
import { buildBreadcrumbJsonLd, buildEventJsonLd } from "@/lib/event-jsonld";
import type { Event, Venue } from "@/lib/types";

const venue: Venue = {
  id: "venue-1",
  name: "Tellus Science Museum",
  address: "100 Tellus Dr",
  city: "Cartersville",
  county: "Bartow",
  state: "GA",
  zip: "30120",
  website: "https://tellusmuseum.org",
  scrape_url: null,
  scrape_method: null,
  preferred_strategy: null,
  categories: [],
  phone: null,
  description: null,
  latitude: null,
  longitude: null,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const event: Event = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  venue_id: venue.id,
  name: "Science Saturday",
  description: "Hands-on science for kids.",
  start_date: "2026-07-04",
  end_date: "2026-07-04",
  start_time: "10:00 AM",
  end_time: "12:00 PM",
  cost: "$8",
  cost_min: 8,
  cost_max: 8,
  is_free: false,
  age_range_min: 4,
  age_range_max: 12,
  categories: ["science-stem"],
  source_url: "https://tellusmuseum.org/events/science-saturday",
  image_url: "https://example.com/science.jpg",
  pricing_notes: null,
  event_type: "event",
  not_for_kids_reason: null,
  expected_attendance: null,
  is_recurring: false,
  recurrence_rule: null,
  status: "published",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  venue,
};

describe("event JSON-LD", () => {
  it("includes schema.org Event fields with a New York offset", () => {
    const jsonLd = buildEventJsonLd(event);
    expect(jsonLd["@type"]).toBe("Event");
    expect(jsonLd.name).toBe("Science Saturday");
    expect(jsonLd.startDate).toBe("2026-07-04T10:00:00-04:00");
    expect(jsonLd.endDate).toBe("2026-07-04T12:00:00-04:00");
    expect(jsonLd.eventStatus).toBe("https://schema.org/EventScheduled");
    expect(jsonLd.eventAttendanceMode).toBe("https://schema.org/OfflineEventAttendanceMode");
    expect(jsonLd.url).toBe("https://cool-kids.io/events/science-saturday-aaaaaaaa");
    expect(jsonLd.image).toBe("https://example.com/science.jpg");
    expect(jsonLd.location).toMatchObject({
      "@type": "Place",
      name: "Tellus Science Museum",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Cartersville",
        addressRegion: "GA",
        postalCode: "30120",
      },
    });
    expect(jsonLd.offers).toMatchObject({
      "@type": "Offer",
      price: 8,
      priceCurrency: "USD",
    });
    expect(jsonLd.organizer).toMatchObject({
      "@type": "Organization",
      name: "Tellus Science Museum",
    });
  });

  it("uses Eastern Standard Time in winter", () => {
    const jsonLd = buildEventJsonLd({
      ...event,
      start_date: "2026-12-29",
      end_date: "2026-12-29",
    });
    expect(jsonLd.startDate).toBe("2026-12-29T10:00:00-05:00");
  });

  it("builds a breadcrumb list", () => {
    const crumbs = buildBreadcrumbJsonLd(event);
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement).toHaveLength(3);
  });

  it("points grown-up events at the grown-ups URL and breadcrumb", () => {
    const adult = { ...event, event_type: "not_for_kids" as const, name: "Trivia Night" };
    const jsonLd = buildEventJsonLd(adult);
    expect(jsonLd.url).toBe("https://cool-kids.io/grown-ups/trivia-night-aaaaaaaa");
    const crumbs = buildBreadcrumbJsonLd(adult);
    expect(JSON.stringify(crumbs)).toContain("/grown-ups");
    expect(JSON.stringify(crumbs)).not.toContain("/events");
  });
});
