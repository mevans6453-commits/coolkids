import { NextRequest } from "next/server";
import { fetchCalendarEvents } from "@/lib/events-query";
import { buildIcsCalendar } from "@/lib/ics";
import { addDaysYmd, todayInNewYork } from "@/scrapers/timezone";

export const revalidate = 3600;

export async function GET(request: NextRequest) {
  const city = request.nextUrl.searchParams.get("city")?.trim() || undefined;
  const venue = request.nextUrl.searchParams.get("venue")?.trim() || undefined;
  const today = todayInNewYork();
  const startDate = addDaysYmd(today, -30);
  const endDate = addDaysYmd(today, 90);

  const events = await fetchCalendarEvents({ startDate, endDate, city, venue });
  const nameParts = ["Cool Kids family events"];
  if (city) nameParts.push(city);
  if (venue) nameParts.push(venue);

  const body = buildIcsCalendar({
    name: nameParts.join(" — "),
    events,
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="cool-kids.ics"',
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
