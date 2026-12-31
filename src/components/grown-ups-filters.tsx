"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";

export type GrownUpSort = "date" | "venue";
export type GrownUpTimeFilter = "all" | "this-week" | "this-weekend" | "this-month" | "next-month";
export type GrownUpCostFilter = "all" | "free" | "paid";
export type GrownUpGroupBy = "none" | "city" | "venue";

type Props = {
  sortBy: GrownUpSort;
  onSortChange: (value: GrownUpSort) => void;
  timeFilter: GrownUpTimeFilter;
  onTimeFilterChange: (value: GrownUpTimeFilter) => void;
  costFilter: GrownUpCostFilter;
  onCostFilterChange: (value: GrownUpCostFilter) => void;
  city: string;
  onCityChange: (value: string) => void;
  county: string;
  onCountyChange: (value: string) => void;
  liveMusicOnly: boolean;
  onLiveMusicOnlyChange: (value: boolean) => void;
  groupBy: GrownUpGroupBy;
  onGroupByChange: (value: GrownUpGroupBy) => void;
  cities: string[];
  counties: string[];
  showLiveMusic: boolean;
  resultCount: number;
  totalCount: number;
  onClearFilters: () => void;
};

const TIME_OPTIONS: [GrownUpTimeFilter, string][] = [
  ["all", "All"],
  ["this-week", "This Week"],
  ["this-weekend", "This Weekend"],
  ["this-month", "This Month"],
  ["next-month", "Next Month"],
];
const COST_OPTIONS: [GrownUpCostFilter, string][] = [
  ["all", "All"],
  ["free", "Free"],
  ["paid", "Paid"],
];
const GROUP_OPTIONS: [GrownUpGroupBy, string][] = [
  ["none", "None (Date)"],
  ["city", "City"],
  ["venue", "Venue"],
];

export default function GrownUpsFilters(props: Props) {
  const hasFilters =
    props.timeFilter !== "all" ||
    props.costFilter !== "all" ||
    props.city !== "all" ||
    props.county !== "all" ||
    props.liveMusicOnly ||
    props.sortBy !== "date" ||
    props.groupBy !== "none";

  return (
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <Dropdown
        label="Sort"
        value={props.sortBy !== "date" ? "Venue" : undefined}
        onClear={props.sortBy !== "date" ? () => props.onSortChange("date") : undefined}
      >
        {(["date", "venue"] as GrownUpSort[]).map((value) => (
          <button
            key={value}
            onClick={() => props.onSortChange(value)}
            className={`block w-full px-4 py-2 text-left text-sm ${props.sortBy === value ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {value === "date" ? "Date" : "Venue"}
          </button>
        ))}
      </Dropdown>

      <Dropdown
        label="Group"
        value={props.groupBy !== "none" ? GROUP_OPTIONS.find(([key]) => key === props.groupBy)?.[1] : undefined}
        onClear={props.groupBy !== "none" ? () => props.onGroupByChange("none") : undefined}
      >
        {GROUP_OPTIONS.map(([value, label]) => (
          <button
            key={value}
            onClick={() => props.onGroupByChange(value)}
            className={`block w-full px-4 py-2 text-left text-sm ${props.groupBy === value ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {label}
          </button>
        ))}
      </Dropdown>

      <Dropdown
        label="When"
        value={props.timeFilter !== "all" ? TIME_OPTIONS.find(([key]) => key === props.timeFilter)?.[1] : undefined}
        onClear={props.timeFilter !== "all" ? () => props.onTimeFilterChange("all") : undefined}
      >
        {TIME_OPTIONS.map(([value, label]) => (
          <button
            key={value}
            onClick={() => props.onTimeFilterChange(value)}
            className={`block w-full px-4 py-2 text-left text-sm ${props.timeFilter === value ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {label}
          </button>
        ))}
      </Dropdown>

      <Dropdown
        label="Cost"
        value={props.costFilter !== "all" ? COST_OPTIONS.find(([key]) => key === props.costFilter)?.[1] : undefined}
        onClear={props.costFilter !== "all" ? () => props.onCostFilterChange("all") : undefined}
      >
        {COST_OPTIONS.map(([value, label]) => (
          <button
            key={value}
            onClick={() => props.onCostFilterChange(value)}
            className={`block w-full px-4 py-2 text-left text-sm ${props.costFilter === value ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {label}
          </button>
        ))}
      </Dropdown>

      <Dropdown
        label="City"
        value={props.city !== "all" ? props.city : undefined}
        onClear={props.city !== "all" ? () => props.onCityChange("all") : undefined}
      >
        <button
          onClick={() => props.onCityChange("all")}
          className={`block w-full px-4 py-2 text-left text-sm ${props.city === "all" ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
        >
          All cities
        </button>
        {props.cities.map((city) => (
          <button
            key={city}
            onClick={() => props.onCityChange(city)}
            className={`block w-full px-4 py-2 text-left text-sm ${props.city === city ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {city}
          </button>
        ))}
      </Dropdown>

      <Dropdown
        label="County"
        value={props.county !== "all" ? props.county : undefined}
        onClear={props.county !== "all" ? () => props.onCountyChange("all") : undefined}
      >
        <button
          onClick={() => props.onCountyChange("all")}
          className={`block w-full px-4 py-2 text-left text-sm ${props.county === "all" ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
        >
          All counties
        </button>
        {props.counties.map((county) => (
          <button
            key={county}
            onClick={() => props.onCountyChange(county)}
            className={`block w-full px-4 py-2 text-left text-sm ${props.county === county ? "bg-stone-100 font-medium text-stone-900" : "text-gray-700 hover:bg-gray-50"}`}
          >
            {county}
          </button>
        ))}
      </Dropdown>

      {props.showLiveMusic && (
        <button
          type="button"
          onClick={() => props.onLiveMusicOnlyChange(!props.liveMusicOnly)}
          className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${
            props.liveMusicOnly
              ? "border-stone-700 bg-stone-800 text-white"
              : "border-gray-200 text-gray-600 hover:bg-gray-50"
          }`}
        >
          Concerts & live music
        </button>
      )}

      {hasFilters && (
        <button onClick={props.onClearFilters} className="text-xs text-stone-700 hover:underline">
          Clear all
        </button>
      )}

      <span className="ml-auto text-xs text-gray-400">
        {props.resultCount} of {props.totalCount}
      </span>
    </div>
  );
}

function Dropdown({
  label,
  value,
  onClear,
  children,
}: {
  label: string;
  value?: string;
  onClear?: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
          value ? "border-stone-700 bg-stone-100 text-stone-900" : "border-gray-200 text-gray-600 hover:bg-gray-50"
        }`}
      >
        {value ? `${label}: ${value}` : label}
        {value && onClear ? (
          <X
            className="ml-1 h-3 w-3"
            onClick={(event) => {
              event.stopPropagation();
              onClear();
              setOpen(false);
            }}
          />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )}
      </button>
      {open && (
        <div
          className="absolute left-0 top-10 z-20 min-w-[160px] rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  );
}
