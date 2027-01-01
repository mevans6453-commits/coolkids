"use client";

import Link from "next/link";
import type { WorthItPick } from "@/lib/worth-it";
import { listingEventPath } from "@/lib/event-slug";
import { formatDateRange } from "@/lib/event-utils";
import { decodeHtmlEntities } from "@/lib/html-utils";

type Props = {
  picks: WorthItPick[];
};

export default function WorthItStrip({ picks }: Props) {
  if (picks.length === 0) return null;

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-stone-50 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">Worth the babysitter</h2>
        <p className="text-xs text-gray-500">Top picks for a night out</p>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {picks.map((pick) => (
          <Link
            key={pick.event.id}
            href={listingEventPath(pick.event, "grown-ups")}
            className="rounded-lg border border-stone-200 bg-white px-3 py-2.5 hover:border-stone-400"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-gray-900">
                {decodeHtmlEntities(pick.event.name)}
              </p>
              <span className="shrink-0 rounded-full bg-stone-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                {pick.reason}
              </span>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {formatDateRange(pick.event.start_date, pick.event.end_date)}
              {pick.event.venue ? ` · ${pick.event.venue.name}` : ""}
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}
