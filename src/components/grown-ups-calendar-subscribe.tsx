"use client";

import { useState } from "react";
import { CalendarPlus, Check, Copy } from "lucide-react";

type Props = {
  compact?: boolean;
};

export default function GrownUpsCalendarSubscribe({ compact = false }: Props) {
  const [copied, setCopied] = useState(false);
  const httpsUrl = "https://cool-kids.io/grown-ups/calendar.ics";
  const webcalUrl = "webcal://cool-kids.io/grown-ups/calendar.ics";
  const googleUrl = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(httpsUrl)}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(httpsUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable; the URL is still visible to copy by hand.
    }
  }

  return (
    <div className={`rounded-xl border border-stone-200 bg-white ${compact ? "p-3" : "p-4"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={webcalUrl}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-stone-800 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-900"
        >
          <CalendarPlus className="h-4 w-4" />
          Subscribe to Cool Parents calendar
        </a>
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50"
        >
          {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied" : "Copy calendar link"}
        </button>
      </div>
      {!compact && (
        <div className="mt-3 space-y-1 text-xs text-stone-500">
          <p>
            Apple / Outlook: tap the button above, or paste{" "}
            <span className="break-all font-medium text-stone-700">{httpsUrl}</span>
          </p>
          <p>
            Google Calendar: open{" "}
            <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-stone-800 hover:underline">
              Add by URL
            </a>
            , or in Google Calendar choose Other calendars → From URL and paste the https link.
          </p>
        </div>
      )}
    </div>
  );
}
