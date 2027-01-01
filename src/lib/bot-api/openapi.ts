import { SITE_URL } from "@/lib/site";
import {
  BOT_FEED_DEFAULT_LIMIT,
  BOT_FEED_MAX_LIMIT,
  BOT_PENDING_CAP,
  BOT_SUBMIT_DAILY_LIMIT,
  BOT_SUBMIT_HOURLY_LIMIT,
} from "./constants";

export function buildOpenApiDocument() {
  return {
    openapi: "3.0.3",
    info: {
      title: "Cool Kids Agent API",
      version: "1.0.0",
      description:
        "Public read-only event search and pending-only event submission for AI agents. Submissions never publish automatically.",
    },
    servers: [{ url: SITE_URL }],
    paths: {
      "/api/v1/events": {
        get: {
          summary: "Search public family events",
          description:
            "Returns upcoming published family events by default. Drafts, cancelled events, senior/civic events, and adults-only Cool Parents events are omitted unless audience=cool-parents or audience=grown-ups. Concerts and live music appear in both feeds.",
          parameters: [
            { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Start of date range. Defaults to today in America/New_York." },
            { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "End of date range." },
            { name: "city", in: "query", schema: { type: "string" }, description: "Venue city, for example Canton." },
            { name: "venue", in: "query", schema: { type: "string" }, description: "Venue name or venue UUID." },
            { name: "q", in: "query", schema: { type: "string" }, description: "Keyword search across event name, description, venue, and city." },
            { name: "free", in: "query", schema: { type: "boolean" }, description: "If true, only free events." },
            { name: "include_hours", in: "query", schema: { type: "boolean", default: true }, description: "Venue hours are public on the site. Set false to hide them." },
            { name: "audience", in: "query", schema: { type: "string", enum: ["kids", "cool-parents", "grown-ups"], default: "kids" }, description: "Defaults to kids. Set cool-parents or grown-ups to return Cool Parents events, including concerts and live music. Senior and civic events stay hidden." },
            { name: "category", in: "query", schema: { type: "string" }, description: "Filter by category slug such as music. Use concerts or live-music to return concerts and live-music shows." },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "limit", in: "query", schema: { type: "integer", default: BOT_FEED_DEFAULT_LIMIT, maximum: BOT_FEED_MAX_LIMIT } },
          ],
          responses: {
            "200": { description: "A page of public events, each with a canonical cool-kids.io URL." },
            "400": { description: "Invalid filter." },
          },
        },
      },
      "/api/v1/events/submit": {
        post: {
          summary: "Submit an event for review",
          description:
            `Always stored as pending in the review queue. Rate limits: ${BOT_SUBMIT_HOURLY_LIMIT}/hour and ${BOT_SUBMIT_DAILY_LIMIT}/day per network. Pending queue cap: ${BOT_PENDING_CAP}.`,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["event_name", "venue_name", "event_date", "source_url"],
                  properties: {
                    event_name: { type: "string" },
                    venue_name: { type: "string" },
                    event_date: { type: "string", format: "date" },
                    event_time: { type: "string" },
                    cost: { type: "string" },
                    description: { type: "string" },
                    source_url: { type: "string", format: "uri" },
                    contact_email: { type: "string", format: "email", description: "Optional. Never returned by this API." },
                  },
                },
                example: {
                  event_name: "Saturday Storytime",
                  venue_name: "Sequoyah Regional Library",
                  event_date: "2027-01-16",
                  event_time: "10:30 AM",
                  cost: "Free",
                  description: "Picture books and songs for preschoolers.",
                  source_url: "https://example.com/storytime",
                },
              },
            },
          },
          responses: {
            "202": { description: "Saved as pending." },
            "400": { description: "Validation error." },
            "409": { description: "Duplicate of a pending suggestion or existing event." },
            "429": { description: "Rate limited or pending queue is full." },
          },
        },
      },
    },
  };
}
