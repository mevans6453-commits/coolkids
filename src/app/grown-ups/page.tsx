import { supabase } from "@/lib/supabase";
import type { Event } from "@/lib/types";
import { Calendar } from "lucide-react";
import GrownUpsClient from "@/components/grown-ups-client";
import GrownUpsCalendarSubscribe from "@/components/grown-ups-calendar-subscribe";
import { displayStartTime } from "@/lib/event-quality";
import { todayInNewYork } from "@/scrapers/timezone";
import { fetchUpcomingGrownUpEvents } from "@/lib/events-query";

export const metadata = {
  title: "Cool Parents - Cool Kids",
  description:
    "Date nights, concerts and grown-up fun for parents who still like to go out. Cool Kids is for cool parents too.",
  openGraph: {
    title: "Cool Parents - Cool Kids",
    description:
      "Date nights, concerts and grown-up fun for parents who still like to go out.",
  },
};

export const revalidate = 300;

export default async function GrownUpsPage() {
  const today = todayInNewYork();
  const events = await fetchUpcomingGrownUpEvents(today);
  const displayEvents = events.map((event) => ({
    ...event,
    start_time: displayStartTime(event.start_time, event.name, event.description),
  }));
  const eventIds = displayEvents.map((event) => event.id);
  const interactions: Array<{ event_id: string; interaction_type: string }> = [];
  for (let i = 0; i < eventIds.length; i += 200) {
    const chunk = eventIds.slice(i, i + 200);
    const { data } = await supabase
      .from("user_event_interactions")
      .select("event_id, interaction_type")
      .in("event_id", chunk)
      .in("interaction_type", ["star", "attending"]);
    interactions.push(...(data ?? []));
  }

  const counts: Record<string, { stars: number; attending: number }> = {};
  for (const row of interactions) {
    if (!counts[row.event_id]) counts[row.event_id] = { stars: 0, attending: 0 };
    if (row.interaction_type === "star") counts[row.event_id].stars++;
    if (row.interaction_type === "attending") counts[row.event_id].attending++;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-wider text-stone-500">For parents</p>
      <h1 className="mt-1 text-3xl font-bold text-gray-900">Cool Parents</h1>
      <p className="mt-2 max-w-2xl text-gray-600">
        Date nights, concerts and grown-up fun for parents who still like to go out.
        Cool Kids is for cool parents too — just not the kids calendar.
      </p>
      <div className="mt-4">
        <GrownUpsCalendarSubscribe />
      </div>

      {displayEvents.length === 0 && (
        <div className="mt-10 rounded-lg border-2 border-dashed border-gray-300 p-12 text-center">
          <Calendar className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-lg font-medium text-gray-900">No Cool Parents events yet</h3>
          <p className="mt-2 text-gray-500">
            Date nights, concerts, and nights out will appear here when venues post them. Check back soon.
          </p>
        </div>
      )}

      {displayEvents.length > 0 && (
        <GrownUpsClient events={displayEvents as Event[]} interactionCounts={counts} />
      )}
    </div>
  );
}
