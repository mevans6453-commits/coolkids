import { supabase } from "@/lib/supabase";
import type { Event, DadJoke as DadJokeType } from "@/lib/types";
import ThisWeekendClient from "@/components/this-weekend-client";
import NewsletterSignup from "@/components/newsletter-signup";
import CalendarSubscribe from "@/components/calendar-subscribe";
import { eventOverlapsRange, getWeekendRange } from "@/lib/weekend";
import { displayStartTime } from "@/lib/event-quality";
import { isPublicEvent } from "@/lib/event-visibility";

export const revalidate = 300;

export const metadata = {
  title: "This Weekend - CoolKids",
  description: "Family events happening this weekend in Cherokee County and North Georgia.",
};

export default async function ThisWeekendPage() {
  const now = new Date();
  const weekend = getWeekendRange(now);
  const { saturdayStr, sundayStr, comingUpEndStr, todayStr, isWeekend } = weekend;

  // Overlap filter: event ends on/after Saturday AND starts on/before the
  // coming-up window end. This keeps ongoing and multi-day events, and
  // stays well under Supabase's 1000-row cap.
  const { data: allEvents } = await supabase
    .from("events")
    .select("*, venue:venues!inner(*)")
    .eq("status", "published")
    .eq("venue.is_active", true)
    .neq("event_type", "hours")
    .not("event_type", "eq", "not_for_kids")
    .lte("start_date", comingUpEndStr)
    .or(`end_date.gte.${saturdayStr},and(end_date.is.null,start_date.gte.${saturdayStr})`)
    .order("start_date", { ascending: true });

  const { data: jokes } = await supabase.from("dad_jokes").select("*");
  const dayOfYear = Math.floor(
    (now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86400000
  );
  const todaysJoke =
    jokes && jokes.length > 0
      ? (jokes[dayOfYear % jokes.length] as DadJokeType)
      : null;

  const weekendEvents: Event[] = [];
  const comingUpEvents: Event[] = [];

  (allEvents as Event[] || []).forEach((raw) => {
    if (!isPublicEvent(raw)) return;
    const e = {
      ...raw,
      start_time: displayStartTime(raw.start_time, raw.name, raw.description),
    };
    if (eventOverlapsRange(e.start_date, e.end_date, saturdayStr, sundayStr)) {
      weekendEvents.push(e);
    } else if (e.start_date > sundayStr && e.start_date <= comingUpEndStr) {
      comingUpEvents.push(e);
    }
  });

  const allEventIds = [...weekendEvents, ...comingUpEvents].map((e) => e.id);
  const { data: interactions } = allEventIds.length > 0
    ? await supabase
        .from("user_event_interactions")
        .select("event_id, interaction_type")
        .in("event_id", allEventIds)
        .in("interaction_type", ["star", "attending"])
    : { data: [] };

  const interactionCounts: Record<string, { stars: number; attending: number }> = {};
  (interactions || []).forEach((i) => {
    if (!interactionCounts[i.event_id]) {
      interactionCounts[i.event_id] = { stars: 0, attending: 0 };
    }
    if (i.interaction_type === "star") interactionCounts[i.event_id].stars++;
    else if (i.interaction_type === "attending") interactionCounts[i.event_id].attending++;
  });

  return (
    <>
    <div className="mx-auto max-w-5xl px-4 pt-6">
      <NewsletterSignup source="weekend" redirectTo="/this-weekend" />
      <div className="mt-3">
        <CalendarSubscribe />
      </div>
    </div>
    <ThisWeekendClient
      weekendEvents={weekendEvents}
      comingUpEvents={comingUpEvents}
      interactionCounts={interactionCounts}
      saturdayStr={saturdayStr}
      sundayStr={sundayStr}
      todayStr={todayStr}
      isWeekend={isWeekend}
      todaysJoke={todaysJoke}
    />
    </>
  );
}
