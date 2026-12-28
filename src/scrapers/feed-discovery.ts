/**
 * Discover RSS / Atom / iCal feeds from a venue page or known URL patterns.
 */

export type DiscoveredFeeds = {
  rss: string[];
  ical: string[];
};

const RSS_TYPES = ["application/rss+xml", "application/atom+xml", "application/xml", "text/xml"];
const ICAL_TYPES = ["text/calendar", "application/ics"];

export function discoverFeedsFromHtml(html: string, pageUrl: string): DiscoveredFeeds {
  const rss: string[] = [];
  const ical: string[] = [];

  const linkRegex = /<link\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const tag = match[0];
    const rel = attr(tag, "rel")?.toLowerCase() || "";
    const type = attr(tag, "type")?.toLowerCase() || "";
    const href = attr(tag, "href");
    if (!href) continue;
    if (rel && !rel.includes("alternate") && !rel.includes("feed")) continue;

    const resolved = resolveUrl(href, pageUrl);
    if (!resolved) continue;

    if (ICAL_TYPES.includes(type) || looksLikeIcal(resolved)) {
      pushUnique(ical, resolved);
    } else if (RSS_TYPES.includes(type) || looksLikeRss(resolved)) {
      pushUnique(rss, resolved);
    }
  }

  const hrefRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  while ((match = hrefRegex.exec(html)) !== null) {
    const resolved = resolveUrl(match[1], pageUrl);
    if (!resolved) continue;
    if (looksLikeIcal(resolved)) pushUnique(ical, resolved);
    else if (looksLikeRss(resolved)) pushUnique(rss, resolved);
  }

  for (const candidate of knownFeedCandidates(pageUrl)) {
    if (looksLikeIcal(candidate)) pushUnique(ical, candidate);
    else pushUnique(rss, candidate);
  }

  return { rss, ical };
}

export function knownFeedCandidates(pageUrl: string): string[] {
  const candidates: string[] = [];
  try {
    const url = new URL(pageUrl.replace(/^webcal:\/\//i, "https://"));
    const host = url.hostname.toLowerCase();

    if (host.includes("libcal.com")) {
      const cid = url.searchParams.get("cid") || url.searchParams.get("cal") || url.searchParams.get("calendar");
      if (cid) {
        candidates.push(`${url.origin}/rss.php?cid=${encodeURIComponent(cid)}&m=month`);
        candidates.push(`${url.origin}/ical_subscribe.php?cid=${encodeURIComponent(cid)}`);
      } else {
        candidates.push(`${url.origin}/rss.php?m=month`);
      }
    }

    if (looksLikeRss(pageUrl) || looksLikeIcal(pageUrl)) {
      candidates.unshift(pageUrl);
    }
  } catch {
    // Ignore invalid URLs
  }
  return candidates;
}

export function looksLikeRss(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes("rss") ||
    lower.includes("/feed") ||
    lower.includes("atom") ||
    lower.endsWith(".xml") ||
    lower.includes("rss.php")
  );
}

export function looksLikeIcal(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.endsWith(".ics") ||
    lower.endsWith(".ical") ||
    lower.includes("webcal") ||
    lower.includes("ical_subscribe") ||
    lower.includes("text/calendar") ||
    lower.includes("outlook-ical")
  );
}

export function resolveUrl(href: string, baseUrl: string): string | null {
  if (!href || href.startsWith("data:") || href.startsWith("javascript:") || href.startsWith("#") || href.startsWith("mailto:")) {
    return null;
  }
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
}

function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  return match ? match[1] : null;
}

function pushUnique(list: string[], value: string): void {
  if (!list.includes(value)) list.push(value);
}
