export const BOT_FEED_DEFAULT_LIMIT = 25;
export const BOT_FEED_MAX_LIMIT = 50;
export const BOT_FEED_MAX_PAGE = 200;

export const BOT_SUBMIT_HOURLY_LIMIT = 8;
export const BOT_SUBMIT_DAILY_LIMIT = 20;
export const BOT_PENDING_CAP = 150;

export const BOT_PLACEHOLDER_EMAIL = "agent-submission@cool-kids.invalid";

export const BOT_SUBMIT_ROUTE = "events-submit";

export const PUBLIC_EVENT_SELECT =
  "id, name, description, start_date, end_date, start_time, end_time, cost, cost_min, cost_max, is_free, pricing_notes, age_range_min, age_range_max, categories, source_url, image_url, event_type, status, not_for_kids_reason, venue:venues!inner(id, name, address, city, county, state, zip, website, is_active)";
