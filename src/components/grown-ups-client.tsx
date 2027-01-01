"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import type { Event } from "@/lib/types";
import EventCard from "@/components/event-card";
import GrownUpsFilters, {
  type GrownUpCostFilter,
  type GrownUpGroupBy,
  type GrownUpSort,
  type GrownUpTimeFilter,
} from "@/components/grown-ups-filters";
import { isLiveMusicEvent, uniqueSorted } from "@/lib/grown-ups";
import { collapseListingEvents, pickWorthItShows } from "@/lib/worth-it";
import WorthItStrip from "@/components/worth-it-strip";

type Props = {
  events: Event[];
  interactionCounts: Record<string, { stars: number; attending: number }>;
};

export default function GrownUpsClient({ events, interactionCounts }: Props) {
  const [sortBy, setSortBy] = useState<GrownUpSort>("date");
  const [timeFilter, setTimeFilter] = useState<GrownUpTimeFilter>("all");
  const [costFilter, setCostFilter] = useState<GrownUpCostFilter>("all");
  const [city, setCity] = useState("all");
  const [county, setCounty] = useState("all");
  const [liveMusicOnly, setLiveMusicOnly] = useState(false);
  const [groupBy, setGroupBy] = useState<GrownUpGroupBy>("none");
  const [searchQuery, setSearchQuery] = useState("");

  const cities = useMemo(
    () => uniqueSorted(events.map((event) => event.venue?.city)),
    [events]
  );
  const counties = useMemo(
    () => uniqueSorted(events.map((event) => event.venue?.county)),
    [events]
  );
  const showLiveMusic = useMemo(() => events.some((event) => isLiveMusicEvent(event)), [events]);

  function clearFilters() {
    setSortBy("date");
    setTimeFilter("all");
    setCostFilter("all");
    setCity("all");
    setCounty("all");
    setLiveMusicOnly(false);
    setGroupBy("none");
    setSearchQuery("");
  }

  const filtered = useMemo(() => {
    let result = [...events];

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter((event) =>
        event.name.toLowerCase().includes(query) ||
        (event.venue?.name ?? "").toLowerCase().includes(query) ||
        (event.description ?? "").toLowerCase().includes(query) ||
        (event.venue?.city ?? "").toLowerCase().includes(query)
      );
    }

    if (timeFilter !== "all") {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      if (timeFilter === "this-week") {
        const endOfWeek = new Date(today);
        endOfWeek.setDate(today.getDate() + (7 - today.getDay()));
        result = result.filter((event) => overlaps(event, today, endOfWeek));
      } else if (timeFilter === "this-weekend") {
        const saturday = new Date(today);
        saturday.setDate(today.getDate() + (6 - today.getDay()));
        const sunday = new Date(saturday);
        sunday.setDate(saturday.getDate() + 1);
        result = result.filter((event) => overlaps(event, saturday, sunday));
      } else if (timeFilter === "this-month") {
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        result = result.filter((event) => overlaps(event, today, endOfMonth));
      } else if (timeFilter === "next-month") {
        const startOfNext = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const endOfNext = new Date(now.getFullYear(), now.getMonth() + 2, 0);
        result = result.filter((event) => overlaps(event, startOfNext, endOfNext));
      }
    }

    if (costFilter === "free") result = result.filter((event) => event.is_free);
    if (costFilter === "paid") result = result.filter((event) => !event.is_free);
    if (city !== "all") result = result.filter((event) => event.venue?.city === city);
    if (county !== "all") result = result.filter((event) => event.venue?.county === county);
    if (liveMusicOnly) result = result.filter((event) => isLiveMusicEvent(event));

    result.sort((a, b) => {
      if (sortBy === "venue") {
        return (a.venue?.name ?? "").localeCompare(b.venue?.name ?? "");
      }
      return a.start_date.localeCompare(b.start_date);
    });

    return collapseListingEvents(result);
  }, [events, searchQuery, timeFilter, costFilter, city, county, liveMusicOnly, sortBy]);

  const collapsedTotal = useMemo(() => collapseListingEvents(events).length, [events]);
  const worthItPicks = useMemo(
    () => (liveMusicOnly ? pickWorthItShows(filtered) : []),
    [liveMusicOnly, filtered]
  );

  const grouped = useMemo(() => {
    if (groupBy === "none") return null;
    const map = new Map<string, Event[]>();
    for (const event of filtered) {
      const key =
        groupBy === "city"
          ? event.venue?.city || "Unknown city"
          : event.venue?.name || "Unknown venue";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(event);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filtered, groupBy]);

  return (
    <>
      <GrownUpsFilters
        sortBy={sortBy}
        onSortChange={setSortBy}
        timeFilter={timeFilter}
        onTimeFilterChange={setTimeFilter}
        costFilter={costFilter}
        onCostFilterChange={setCostFilter}
        city={city}
        onCityChange={setCity}
        county={county}
        onCountyChange={setCounty}
        liveMusicOnly={liveMusicOnly}
        onLiveMusicOnlyChange={setLiveMusicOnly}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        cities={cities}
        counties={counties}
        showLiveMusic={showLiveMusic}
        resultCount={filtered.length}
        totalCount={collapsedTotal}
        onClearFilters={clearFilters}
      />

      {liveMusicOnly && <WorthItStrip picks={worthItPicks} />}

      <div className="relative mt-4">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          placeholder="Search Cool Parents events, venues, cities..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-10 pr-10 text-sm text-gray-900 placeholder-gray-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="mt-10 rounded-lg border-2 border-dashed border-gray-300 p-12 text-center">
          <p className="text-gray-500">No Cool Parents events match your filters.</p>
          <button onClick={clearFilters} className="mt-2 text-sm text-stone-800 hover:underline">
            Clear filters
          </button>
        </div>
      ) : grouped ? (
        <div className="mt-6 space-y-8">
          {grouped.map(([label, groupEvents]) => (
            <div key={label}>
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-lg font-semibold text-gray-900">{label}</h2>
                <span className="text-xs text-gray-400">
                  {groupEvents.length} event{groupEvents.length !== 1 ? "s" : ""}
                </span>
              </div>
              <div className="space-y-2">
                {groupEvents.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    starCount={interactionCounts[event.id]?.stars ?? 0}
                    attendingCount={interactionCounts[event.id]?.attending ?? 0}
                    view="list"
                    audience="grown-ups"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-6 space-y-2">
          {filtered.map((event) => (
            <EventCard
              key={event.id}
              event={event}
              starCount={interactionCounts[event.id]?.stars ?? 0}
              attendingCount={interactionCounts[event.id]?.attending ?? 0}
              view="list"
              audience="grown-ups"
            />
          ))}
        </div>
      )}
    </>
  );
}

function overlaps(event: Event, start: Date, end: Date): boolean {
  const eventStart = new Date(event.start_date + "T00:00:00");
  const eventEnd = event.end_date ? new Date(event.end_date + "T00:00:00") : eventStart;
  return eventEnd >= start && eventStart <= end;
}
