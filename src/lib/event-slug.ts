/**
 * Stable, unique event URL slugs: slugified name + 8-character id suffix.
 * Example: "Morning Handcrafters" + 3f2b36e8-... → morning-handcrafters-3f2b36e8
 */

const SUFFIX_RE = /-([0-9a-f]{8})$/i;

export function slugifyEventName(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= 80) return slug || "event";
  const trimmed = slug.slice(0, 80).replace(/-[^-]*$/, "").replace(/-+$/g, "");
  return trimmed || slug.slice(0, 80) || "event";
}

export function eventIdSuffix(id: string): string {
  return id.replace(/-/g, "").slice(0, 8).toLowerCase();
}

export function eventSlug(event: { id: string; name: string }): string {
  return `${slugifyEventName(event.name)}-${eventIdSuffix(event.id)}`;
}

export function eventPath(event: {
  id: string;
  name: string;
  event_type?: string | null;
}): string {
  const slug = eventSlug(event);
  if (event.event_type === "not_for_kids") return `/grown-ups/${slug}`;
  return `/events/${slug}`;
}

export function grownUpEventPath(event: { id: string; name: string }): string {
  return `/grown-ups/${eventSlug(event)}`;
}

/** Cool Parents cards, feeds, and pages use the grown-ups URL, including dual-listed concerts. */
export function listingEventPath(
  event: { id: string; name: string; event_type?: string | null },
  audience: "kids" | "grown-ups" = "kids"
): string {
  if (audience === "grown-ups") return grownUpEventPath(event);
  return eventPath(event);
}

/** Pull the 8-character id suffix from a slug, if present. */
export function parseEventSlugSuffix(slug: string): string | null {
  const match = slug.trim().toLowerCase().match(SUFFIX_RE);
  return match ? match[1] : null;
}

/**
 * UUID range covering every id whose hex form starts with the 8-character suffix.
 * Used to look up an event from its public slug without a stored slug column.
 */
export function uuidPrefixRange(suffix: string): { min: string; max: string } | null {
  const hex = suffix.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(hex)) return null;
  return {
    min: `${hex}-0000-0000-0000-000000000000`,
    max: `${hex}-ffff-ffff-ffff-ffffffffffff`,
  };
}
