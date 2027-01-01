import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

export function GET() {
  const body = `# Cool Kids

Cool Kids lists family-friendly events near Canton, GA, Cherokee County, and North Georgia.

## Key pages
- Events: ${SITE_URL}/events
- This weekend: ${SITE_URL}/this-weekend
- Venues: ${SITE_URL}/venues
- Event pages: ${SITE_URL}/events/{slug}
- Cool Parents: ${SITE_URL}/grown-ups
- Cool Parents event pages: ${SITE_URL}/grown-ups/{slug}

## Feeds
- Calendar (ICS): ${SITE_URL}/calendar.ics
- Cool Parents calendar (ICS): ${SITE_URL}/grown-ups/calendar.ics
- Sitemap: ${SITE_URL}/sitemap.xml
- Agent event search (JSON): ${SITE_URL}/api/v1/events
- OpenAPI: ${SITE_URL}/openapi.json

Optional calendar filters: ${SITE_URL}/calendar.ics?city=Canton or ${SITE_URL}/calendar.ics?venue=Tellus
The kids calendar never includes adults-only Cool Parents events. Concerts and live music appear on both calendars. Use the Cool Parents calendar for date nights, concerts, and nights out. Senior and civic events stay hidden from both calendars.

## Agent API

### Search events
GET ${SITE_URL}/api/v1/events

Defaults to upcoming published family events. Drafts, cancelled events, senior/civic events, and Cool Parents events are omitted unless you opt in.
Each event includes a canonical \`url\` on cool-kids.io.

Filters:
- from, to: YYYY-MM-DD date range
- city: venue city, for example Canton
- venue: venue name or UUID
- q or keyword: search name, description, venue, and city
- free=true: only free events
- include_hours=false: hide venue hours
- audience=cool-parents or audience=grown-ups: return Cool Parents events instead of family events (default is kids). Concerts and live music appear in both feeds. Senior and civic events stay hidden.
- category: category slug such as music. Use category=concerts or category=live-music for concerts and live-music shows.
- page, limit: pagination (default 25, max 50)

Example:
curl "${SITE_URL}/api/v1/events?city=Canton&free=true&limit=10"

### Submit an event
POST ${SITE_URL}/api/v1/events/submit
Content-Type: application/json

Submissions always land as pending in the review queue. Nothing submitted here is published automatically.
A source link is required. Past dates are rejected. Duplicate pending suggestions and existing events are rejected.
Contact emails are stored for review only and are never returned by this API.

Example:
curl -X POST "${SITE_URL}/api/v1/events/submit" \\
  -H "Content-Type: application/json" \\
  -d '{
    "event_name": "Saturday Storytime",
    "venue_name": "Sequoyah Regional Library",
    "event_date": "2027-01-16",
    "event_time": "10:30 AM",
    "cost": "Free",
    "description": "Picture books and songs for preschoolers.",
    "source_url": "https://example.com/storytime"
  }'

A successful submission returns HTTP 202 with status "pending".
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
