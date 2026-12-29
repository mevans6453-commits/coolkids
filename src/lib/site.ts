/** Canonical public site URL used in metadata, sitemaps, calendars, and shares. */
export const SITE_URL = "https://cool-kids.io";

export const SITE_NAME = "Cool Kids";

export function absoluteUrl(path: string): string {
  if (!path) return SITE_URL;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
