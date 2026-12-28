import { describe, expect, it } from "vitest";
import { discoverFeedsFromHtml, knownFeedCandidates } from "@/scrapers/feed-discovery";
import { parseIcal } from "@/scrapers/ical-parse";
import { parseRssFeed } from "@/scrapers/rss-parse";

describe("RSS / LibCal parser", () => {
  it("reads LibCal date and time fields instead of the RSS pub date", () => {
    const xml = `<?xml version="1.0"?>
      <rss version="2.0" xmlns:libcal="https://libcal.com">
        <channel>
          <item>
            <title>Toddler Music and Moves</title>
            <link>https://seqlib.libcal.com/event/17731486</link>
            <description>&lt;p&gt;Drop-in music class for toddlers.&lt;/p&gt;</description>
            <libcal:description>&amp;#x3C;p&amp;#x3E;Drop-in music class for toddlers.&amp;#x3C;/p&amp;#x3E;</libcal:description>
            <libcal:date>2026-12-28</libcal:date>
            <libcal:start>11:00:00</libcal:start>
            <libcal:end>12:00:00</libcal:end>
          </item>
        </channel>
      </rss>`;

    const events = parseRssFeed(xml, ["library"], { start: "2026-12-01", end: "2027-02-28" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: "Toddler Music and Moves",
      start_date: "2026-12-28",
      start_time: "11 AM",
      end_time: "12 PM",
      source_url: "https://seqlib.libcal.com/event/17731486",
    });
    expect(events[0].description).toContain("Drop-in music class for toddlers");
    expect(events[0].description).not.toContain("<p>");
  });

  it("parses Atom entries that include an event date in the summary", () => {
    const xml = `<?xml version="1.0"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Family Kite Day</title>
          <link href="https://park.example/events/kite-day"/>
          <summary>Join us Saturday, April 11, 2026 from 10 AM to 1 PM. Free admission.</summary>
        </entry>
      </feed>`;

    const events = parseRssFeed(xml, ["outdoor"]);
    expect(events[0].start_date).toBe("2026-04-11");
    expect(events[0].is_free).toBe(true);
  });
});

describe("iCal parser", () => {
  it("converts UTC timestamps to America/New_York and keeps upcoming events", () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20261201T030000Z
DTEND:20261201T040000Z
SUMMARY:Evening Storytime
DESCRIPTION:Pajama stories
URL:https://library.example/event/evening
END:VEVENT
END:VCALENDAR`;

    const events = parseIcal(ics, ["library"], { start: "2026-11-01", end: "2026-12-31" });
    expect(events).toHaveLength(1);
    expect(events[0].start_date).toBe("2026-11-30");
    expect(events[0].start_time).toBe("10 PM");
  });

  it("expands weekly recurrences inside the scrape window", () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20261207T100000
DTEND;TZID=America/New_York:20261207T110000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Monday Music Class
END:VEVENT
END:VCALENDAR`;

    const events = parseIcal(ics, ["library"], { start: "2026-12-01", end: "2026-12-31" });
    expect(events.map((event) => event.start_date)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(events[0].start_time).toBe("10 AM");
  });
});

describe("feed discovery", () => {
  it("finds alternate RSS and iCal links on a venue page", () => {
    const html = `
      <link rel="alternate" type="application/rss+xml" href="/events/feed" />
      <link rel="alternate" type="text/calendar" href="/calendar.ics" />
    `;
    const feeds = discoverFeedsFromHtml(html, "https://venue.example/events");
    expect(feeds.rss).toContain("https://venue.example/events/feed");
    expect(feeds.ical).toContain("https://venue.example/calendar.ics");
  });

  it("builds LibCal RSS and iCal URLs from a calendar page", () => {
    const candidates = knownFeedCandidates(
      "https://seqlib.libcal.com/calendar/events?cid=19550&t=g&d=0000-00-00&cal=19550&inc=0"
    );
    expect(candidates).toContain("https://seqlib.libcal.com/rss.php?cid=19550&m=month");
    expect(candidates).toContain("https://seqlib.libcal.com/ical_subscribe.php?cid=19550");
  });
});
