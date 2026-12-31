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
- Grown-ups: ${SITE_URL}/grown-ups
- Grown-up event pages: ${SITE_URL}/grown-ups/{slug}

## Feeds
- Calendar (ICS): ${SITE_URL}/calendar.ics
- Grown-ups calendar (ICS): ${SITE_URL}/grown-ups/calendar.ics
- Sitemap: ${SITE_URL}/sitemap.xml
- Agent event search (JSON): ${SITE_URL}/api/v1/events
- OpenAPI: ${SITE_URL}/openapi.json

Optional calendar filters: ${SITE_URL}/calendar.ics?city=Canton or ${SITE_URL}/calendar.ics?venue=Tellus
The kids calendar never includes adult events. Use the grown-ups calendar for those.

## Agent API

### Search events
GET ${SITE_URL}/api/v1/events

Defaults to upcoming published family events. Drafts, cancelled events, and not-for-kids events are omitted unless you opt in.
Each event includes a canonical \`url\` on cool-kids.io.

Filters:
- from, to: YYYY-MM-DD date range
- city: venue city, for example Canton
- venue: venue name or UUID
- q or keyword: search name, description, venue, and city
- free=true: only free events
- include_hours=false: hide venue hours
- audience=grown-ups: return adult events instead of family events (default is kids)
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
