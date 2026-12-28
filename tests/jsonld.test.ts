import { describe, expect, it } from "vitest";
import { extractEvents, parseJsonLdEvents } from "@/scrapers/strategies/jsonld-strategy";

describe("JSON-LD extraction", () => {
  it("walks @graph, EventSeries subEvents, and nested arrays", () => {
    const data = {
      "@graph": [
        {
          "@type": "EventSeries",
          name: "Summer Concerts",
          subEvent: [
            {
              "@type": "MusicEvent",
              name: "Lawn Night",
              startDate: "2026-06-12T19:00:00",
            },
          ],
        },
        [
          {
            "@type": "Event",
            name: "Art Walk",
            startDate: "2026-06-13",
          },
        ],
      ],
    };

    const events = extractEvents(data);
    expect(events.map((event) => event.name)).toEqual(["Summer Concerts", "Lawn Night", "Art Walk"]);
  });

  it("maps offers, relative URLs, and UTC start times", () => {
    const html = `
      <script type="application/ld+json">
        {
          "@type": "Event",
          "name": "Night Hike",
          "startDate": "2026-03-22T03:00:00Z",
          "url": "/events/night-hike",
          "image": "/images/hike.jpg",
          "offers": { "@type": "AggregateOffer", "lowPrice": "5", "highPrice": "12" }
        }
      </script>
    `;

    const events = parseJsonLdEvents(html, ["outdoor"], "https://park.example/calendar");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: "Night Hike",
      start_date: "2026-03-21",
      start_time: "11 PM",
      cost: "$5-$12",
      source_url: "https://park.example/events/night-hike",
      image_url: "https://park.example/images/hike.jpg",
    });
  });
});
