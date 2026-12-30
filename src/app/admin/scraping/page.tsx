import { createClient } from "@/lib/supabase/server";
import ScrapeDashboard from "@/components/admin/scrape-dashboard";

export const revalidate = 0; // Always fresh data for admin

export const metadata = {
  title: "Admin Dashboard - CoolKids",
  description: "Venue management, suggestions, and scraping.",
};

export default async function AdminScrapingPage() {
  const supabase = await createClient();

  // Fetch all venues
  const { data: venues } = await supabase
    .from("venues")
    .select("id, name, preferred_strategy, scrape_url, is_active, categories")
    .order("name");

  // Fetch recent scrape runs (latest 500 — enough to get most recent per venue)
  const { data: scrapeRuns } = await supabase
    .from("scrape_runs")
    .select("*")
    .order("run_date", { ascending: false })
    .limit(500);

  // Fetch only upcoming events (no point showing past events in admin)
  const today = new Date().toISOString().split("T")[0];
  const { data: events } = await supabase
    .from("events")
    .select("id, venue_id, name, event_type, age_range_min, age_range_max")
    .eq("status", "published")
    .gte("start_date", today);

  // Fetch pending venue suggestions
  const { data: suggestions } = await supabase
    .from("venue_suggestions")
    .select("*")
    .order("created_at", { ascending: false });

  // Fetch pending event suggestions, including agent submissions
  const { data: eventSuggestions } = await supabase
    .from("event_suggestions")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  // Fetch user count via RPC function (bypasses RLS)
  const { data: userCount } = await supabase.rpc("get_user_count");

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-bold text-gray-900">Admin Dashboard</h1>
      <p className="mt-2 text-gray-600">
        Venue management, user suggestions, and scraping operations.
      </p>
      <ScrapeDashboard
        venues={venues ?? []}
        scrapeRuns={scrapeRuns ?? []}
        events={events ?? []}
        suggestions={suggestions ?? []}
        eventSuggestions={eventSuggestions ?? []}
        userCount={userCount ?? 0}
      />
    </div>
  );
}
