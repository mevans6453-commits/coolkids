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

## Feeds
- Calendar (ICS): ${SITE_URL}/calendar.ics
- Sitemap: ${SITE_URL}/sitemap.xml

Optional calendar filters: ${SITE_URL}/calendar.ics?city=Canton or ${SITE_URL}/calendar.ics?venue=Tellus
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
