import type { Event } from "@/lib/types";
import { decodeHtmlEntities } from "@/lib/html-utils";
import { toNewYorkIso } from "@/lib/event-datetime";
import { listingEventPath } from "@/lib/event-slug";
import { SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/site";

type JsonLd = Record<string, unknown>;

export function buildEventJsonLd(
  event: Event,
  audience: "kids" | "grown-ups" = event.event_type === "not_for_kids" ? "grown-ups" : "kids"
): JsonLd {
  const name = decodeHtmlEntities(event.name);
  const grownUp = audience === "grown-ups";
  const description = event.description
    ? decodeHtmlEntities(event.description)
    : grownUp
      ? `${name}${event.venue ? ` at ${event.venue.name}` : ""} — a Cool Parents event listed on Cool Kids.`
      : `${name}${event.venue ? ` at ${event.venue.name}` : ""} — a family event listed on Cool Kids.`;
  const path = listingEventPath(event, audience);
  const url = absoluteUrl(path);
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
    jsonLd.image = absoluteUrl(`${path}/opengraph-image`);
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

export function buildBreadcrumbJsonLd(
  event: Event,
  audience: "kids" | "grown-ups" = event.event_type === "not_for_kids" ? "grown-ups" : "kids"
): JsonLd {
  const grownUp = audience === "grown-ups";
  const items = [
    { name: "Home", path: "/" },
    grownUp
      ? { name: "Cool Parents", path: "/grown-ups" }
      : { name: "Events", path: "/events" },
    { name: decodeHtmlEntities(event.name), path: listingEventPath(event, audience) },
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
