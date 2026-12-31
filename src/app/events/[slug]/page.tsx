import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Calendar, Clock, ExternalLink, MapPin } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fetchEventBySlug, fetchGrownUpEventBySlug } from "@/lib/events-query";
import { eventPath, eventSlug, grownUpEventPath } from "@/lib/event-slug";
import { isPastEvent } from "@/lib/event-visibility";
import { buildBreadcrumbJsonLd, buildEventJsonLd } from "@/lib/event-jsonld";
import { formatDateRange } from "@/lib/event-utils";
import { decodeHtmlEntities } from "@/lib/html-utils";
import { displayStartTime } from "@/lib/event-quality";
import { buildGoogleCalendarUrl } from "@/lib/google-calendar";
import { SITE_NAME, absoluteUrl } from "@/lib/site";
import InteractionButtons from "@/components/interaction-buttons";
import EventActions from "@/components/event-actions";
import ShareButton from "@/components/share-button";
import NewsletterSignup from "@/components/newsletter-signup";

export const revalidate = 3600;
export const dynamicParams = true;

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await fetchEventBySlug(slug);
  if (!event) {
    const grownUp = await fetchGrownUpEventBySlug(slug);
    if (grownUp) redirect(grownUpEventPath(grownUp));
    return { title: "Event not found | Cool Kids", robots: { index: false, follow: false } };
  }

  const name = decodeHtmlEntities(event.name);
  const venueName = event.venue?.name ?? "Local venue";
  const city = event.venue?.city ?? "North Georgia";
  const title = `${name} – ${venueName}, ${city} | Cool Kids`;
  const description = event.description
    ? decodeHtmlEntities(event.description).slice(0, 160)
    : `${name} at ${venueName} in ${city}. Family event details, date, time, and cost on Cool Kids.`;
  const canonical = absoluteUrl(eventPath(event));

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: SITE_NAME,
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function EventPage({ params }: PageProps) {
  const { slug } = await params;
  const event = await fetchEventBySlug(slug);
  if (!event) {
    const grownUp = await fetchGrownUpEventBySlug(slug);
    if (grownUp) redirect(grownUpEventPath(grownUp));
    notFound();
  }

  const canonicalSlug = eventSlug(event);
  if (slug !== canonicalSlug) {
    redirect(eventPath(event));
  }

  const displayEvent = {
    ...event,
    start_time: displayStartTime(event.start_time, event.name, event.description),
  };
  const past = isPastEvent(displayEvent);
  const name = decodeHtmlEntities(displayEvent.name);
  const description = displayEvent.description
    ? decodeHtmlEntities(displayEvent.description)
    : null;
  const sourceUrl = displayEvent.source_url || displayEvent.venue?.website || null;

  const { data: interactions } = await supabase
    .from("user_event_interactions")
    .select("interaction_type")
    .eq("event_id", displayEvent.id)
    .in("interaction_type", ["star", "attending"]);

  let stars = 0;
  let attending = 0;
  for (const row of interactions ?? []) {
    if (row.interaction_type === "star") stars++;
    if (row.interaction_type === "attending") attending++;
  }

  const jsonLd = buildEventJsonLd(displayEvent);
  const breadcrumbs = buildBreadcrumbJsonLd(displayEvent);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }}
      />

      <nav className="text-sm text-gray-500" aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link href="/" className="hover:text-[var(--primary)]">Home</Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/events" className="hover:text-[var(--primary)]">Events</Link>
          </li>
          <li aria-hidden="true">/</li>
          <li className="text-gray-700">{name}</li>
        </ol>
      </nav>

      {past && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          This event has passed
        </p>
      )}

      <h1 className="mt-4 text-3xl font-bold text-gray-900">{name}</h1>

      <div className="mt-4 space-y-2 text-gray-600">
        <p className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-[var(--primary)]" />
          <span className="font-medium text-[var(--primary)]">
            {formatDateRange(displayEvent.start_date, displayEvent.end_date)}
          </span>
        </p>
        {displayEvent.start_time && (
          <p className="flex items-center gap-2">
            <Clock className="h-4 w-4" />
            {displayEvent.start_time}
            {displayEvent.end_time ? ` – ${displayEvent.end_time}` : ""}
          </p>
        )}
        {displayEvent.venue && (
          <p className="flex items-center gap-2">
            <MapPin className="h-4 w-4" />
            <Link
              href={`/venues#venue-${displayEvent.venue.id}`}
              className="hover:text-[var(--primary)]"
            >
              {displayEvent.venue.name}, {displayEvent.venue.city}
            </Link>
          </p>
        )}
        <p>
          {displayEvent.is_free ? (
            <span className="rounded-full bg-green-50 px-2.5 py-0.5 text-sm font-semibold text-green-600 border border-green-100">
              FREE
            </span>
          ) : displayEvent.cost ? (
            <span className="font-medium text-gray-800">{displayEvent.cost}</span>
          ) : (
            <span>Cost not listed</span>
          )}
          {displayEvent.pricing_notes && (
            <span className="ml-2 text-sm text-gray-500">{displayEvent.pricing_notes}</span>
          )}
        </p>
      </div>

      {description && (
        <p className="mt-6 whitespace-pre-line text-gray-700">{description}</p>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <a
          href={buildGoogleCalendarUrl(displayEvent)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Add to Google Calendar
        </a>
        <ShareButton event={displayEvent} />
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--primary)]/10 bg-[var(--primary)]/5 px-4 py-2 text-sm font-medium text-[var(--primary)] hover:bg-[var(--primary)]/10"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Source
          </a>
        )}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <InteractionButtons
          eventId={displayEvent.id}
          initialStarCount={stars}
          initialAttendingCount={attending}
          event={displayEvent}
        />
        <EventActions event={displayEvent} />
      </div>

      <div className="mt-10">
        <NewsletterSignup
          source="event"
          redirectTo={eventPath(displayEvent)}
          heading="Get this weekend's best kid events every Thursday"
        />
      </div>
    </div>
  );
}
