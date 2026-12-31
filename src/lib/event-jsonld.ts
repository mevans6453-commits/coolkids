import type { Event } from "@/lib/types";
import { decodeHtmlEntities } from "@/lib/html-utils";
import { toNewYorkIso } from "@/lib/event-datetime";
import { eventPath } from "@/lib/event-slug";
import { SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/site";

type JsonLd = Record<string, unknown>;

export function buildEventJsonLd(event: Event): JsonLd {
  const name = decodeHtmlEntities(event.name);
  const grownUp = event.event_type === "not_for_kids";
  const description = event.description
    ? decodeHtmlEntities(event.description)
    : grownUp
      ? `${name}${event.venue ? ` at ${event.venue.name}` : ""} — an adult event listed on Cool Kids Grown-ups.`
      : `${name}${event.venue ? ` at ${event.venue.name}` : ""} — a family event listed on Cool Kids.`;
  const url = absoluteUrl(eventPath(event));
  const startDate = toNewYorkIso(event.start_date, event.start_time);
  const endDate = event.end_date || event.end_time
    ? toNewYorkIso(event.end_date || event.start_date, event.end_time || event.start_time)
    : undefined;

  const jsonLd: JsonLd = {
    "@context": "https://schema.org",
    "@type": "Event",
    name,
    startDate,
    eventStatus: event.status === "cancelled"
      ? "https://schema.org/EventCancelled"
      : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    description,
    url,
    organizer: {
      "@type": "Organization",
      name: event.venue?.name || SITE_NAME,
      url: event.venue?.website || SITE_URL,
    },
  };

  if (endDate) jsonLd.endDate = endDate;

  if (event.image_url) {
    jsonLd.image = event.image_url;
  } else {
    jsonLd.image = absoluteUrl(`${eventPath(event)}/opengraph-image`);
  }

  if (event.venue) {
    jsonLd.location = {
      "@type": "Place",
      name: event.venue.name,
      address: {
        "@type": "PostalAddress",
        streetAddress: event.venue.address || undefined,
        addressLocality: event.venue.city,
        addressRegion: event.venue.state || "GA",
        postalCode: event.venue.zip || undefined,
        addressCountry: "US",
      },
    };
  }

  const offers = buildOffers(event, url);
  if (offers) jsonLd.offers = offers;

  return jsonLd;
}

export function buildBreadcrumbJsonLd(event: Event): JsonLd {
  const grownUp = event.event_type === "not_for_kids";
  const items = [
    { name: "Home", path: "/" },
    grownUp
      ? { name: "Grown-ups", path: "/grown-ups" }
      : { name: "Events", path: "/events" },
    { name: decodeHtmlEntities(event.name), path: eventPath(event) },
  ];

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

function buildOffers(event: Event, url: string): JsonLd | null {
  const known =
    event.is_free ||
    event.cost_min != null ||
    event.cost_max != null ||
    Boolean(event.cost);
  if (!known) return null;

  const price = event.is_free ? 0 : event.cost_min ?? event.cost_max ?? undefined;
  const offers: JsonLd = {
    "@type": "Offer",
    url: event.source_url || url,
    availability: "https://schema.org/InStock",
    priceCurrency: "USD",
  };
  if (price != null) offers.price = price;
  if (event.cost) offers.description = event.cost;
  return offers;
}
