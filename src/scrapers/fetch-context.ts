/**
 * Shared HTTP fetch for one venue scrape run.
 *
 * JSON-LD, feed discovery, and HTML strategies reuse the same venue page
 * instead of downloading it 3–4 times.
 */

export const SCRAPE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const SCRAPE_TIMEOUT_MS = 15000;

export type FetchLike = typeof fetch;

export type FetchedResource = {
  ok: boolean;
  status: number;
  url: string;
  contentType: string | null;
  text: string;
  error: string | null;
};

export const HTML_SUBPAGE_LIMIT = 20;
export const HTML_FETCH_BUDGET = 28;

export type VenueFetchContext = {
  scrapeUrl: string;
  page: FetchedResource | null;
  fetchCount: number;
  fetchedUrls: string[];
  htmlFetchCount: number;
  aborted: boolean;
  getPage: () => Promise<FetchedResource>;
  fetchUrl: (url: string, accept?: string) => Promise<FetchedResource>;
  /** Replace the cached venue page with Playwright-rendered HTML. */
  setRenderedPage: (html: string, url?: string) => void;
  hasVisited: (url: string) => boolean;
  markVisited: (url: string) => void;
  canFetchHtmlPage: () => boolean;
  noteHtmlFetch: () => void;
  abort: () => void;
};

/** Strip hash and trailing slash so /events and /events/#top count as the same page. */
export function normalizeCrawlUrl(url: string): string {
  try {
    const parsed = new URL(url.replace(/^webcal:\/\//i, "https://"));
    parsed.hash = "";
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return url.replace(/#.*$/, "").replace(/\/$/, "");
  }
}

export function createVenueFetchContext(
  scrapeUrl: string,
  fetchImpl: FetchLike = fetch
): VenueFetchContext {
  const cache = new Map<string, Promise<FetchedResource>>();
  const fetchedUrls: string[] = [];
  const visitedUrls = new Set<string>();
  let fetchCount = 0;
  let htmlFetchCount = 0;
  let aborted = false;
  let page: FetchedResource | null = null;

  const markVisited = (url: string) => {
    visitedUrls.add(normalizeCrawlUrl(url));
  };

  const hasVisited = (url: string) => visitedUrls.has(normalizeCrawlUrl(url));

  const fetchUrl = (url: string, accept?: string): Promise<FetchedResource> => {
    if (aborted) {
      return Promise.resolve({
        ok: false,
        status: 0,
        url,
        contentType: null,
        text: "",
        error: "Venue scrape aborted",
      });
    }

    const key = `${normalizeCrawlUrl(url)}::${accept || ""}`;
    const existing = cache.get(key);
    if (existing) return existing;

    markVisited(url);
    const pending = doFetch(url, fetchImpl, accept).then((result) => {
      fetchCount += 1;
      fetchedUrls.push(url);
      markVisited(result.url || url);
      return result;
    });
    cache.set(key, pending);
    return pending;
  };

  const getPage = async (): Promise<FetchedResource> => {
    if (page) return page;
    page = await fetchUrl(normalizeFetchUrl(scrapeUrl));
    markVisited(scrapeUrl);
    return page;
  };

  const setRenderedPage = (html: string, url?: string) => {
    page = {
      ok: true,
      status: 200,
      url: url || scrapeUrl,
      contentType: "text/html",
      text: html,
      error: null,
    };
  };

  return {
    scrapeUrl,
    get page() {
      return page;
    },
    get fetchCount() {
      return fetchCount;
    },
    get htmlFetchCount() {
      return htmlFetchCount;
    },
    get aborted() {
      return aborted;
    },
    fetchedUrls,
    getPage,
    fetchUrl,
    setRenderedPage,
    hasVisited,
    markVisited,
    canFetchHtmlPage: () => !aborted && htmlFetchCount < HTML_FETCH_BUDGET,
    noteHtmlFetch: () => {
      htmlFetchCount += 1;
    },
    abort: () => {
      aborted = true;
    },
  };
}

export async function fetchResource(
  url: string,
  options: { accept?: string; timeoutMs?: number; fetchImpl?: FetchLike } = {}
): Promise<FetchedResource> {
  return doFetch(url, options.fetchImpl || fetch, options.accept, options.timeoutMs);
}

function normalizeFetchUrl(url: string): string {
  return url.replace(/^webcal:\/\//i, "https://");
}

async function doFetch(
  url: string,
  fetchImpl: FetchLike,
  accept?: string,
  timeoutMs: number = SCRAPE_TIMEOUT_MS
): Promise<FetchedResource> {
  const target = normalizeFetchUrl(url);
  const first = await fetchOnce(target, fetchImpl, accept, timeoutMs);
  if (first.ok) return first;

  const shouldRetryHttp1 =
    first.status === 0 ||
    first.status === 403 ||
    first.status === 429 ||
    /HTTP\/2|PROTOCOL_ERROR|fetch failed|ECONNRESET/i.test(first.error || "");

  if (!shouldRetryHttp1) return first;

  const retry = await fetchHttp1(target, accept, timeoutMs);
  if (retry.ok) return retry;
  return retry.error ? retry : first;
}

function scrapeHeaders(accept?: string): Record<string, string> {
  return {
    "User-Agent": SCRAPE_USER_AGENT,
    Accept: accept || "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
  };
}

async function fetchOnce(
  target: string,
  fetchImpl: FetchLike,
  accept: string | undefined,
  timeoutMs: number
): Promise<FetchedResource> {
  try {
    const response = await fetchImpl(target, {
      headers: scrapeHeaders(accept),
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      url: response.url || target,
      contentType: response.headers.get("content-type"),
      text,
      error: response.ok ? null : `HTTP ${response.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url: target,
      contentType: null,
      text: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fetchHttp1(
  target: string,
  accept: string | undefined,
  timeoutMs: number
): Promise<FetchedResource> {
  try {
    const result = await requestHttp1(target, accept, timeoutMs, 0);
    return result;
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url: target,
      contentType: null,
      text: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function requestHttp1(
  target: string,
  accept: string | undefined,
  timeoutMs: number,
  redirects: number
): Promise<FetchedResource> {
  const parsed = new URL(target);
  const transport = parsed.protocol === "http:" ? await import("node:http") : await import("node:https");

  const response = await new Promise<{
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
    url: string;
  }>((resolve, reject) => {
    const req = transport.request(
      parsed,
      {
        method: "GET",
        headers: scrapeHeaders(accept),
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
            url: target,
          });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`HTTP/1.1 fetch timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
    req.end();
  });

  const location = headerValue(response.headers.location);
  if (location && response.status >= 300 && response.status < 400 && redirects < 5) {
    const nextUrl = new URL(location, target).toString();
    return requestHttp1(nextUrl, accept, timeoutMs, redirects + 1);
  }

  const ok = response.status >= 200 && response.status < 300;
  return {
    ok,
    status: response.status,
    url: response.url,
    contentType: headerValue(response.headers["content-type"]),
    text: response.body,
    error: ok ? null : `HTTP ${response.status}`,
  };
}

function headerValue(value: string | string[] | undefined): string | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] || null : value;
}
