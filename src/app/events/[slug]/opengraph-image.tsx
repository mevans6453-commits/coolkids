import { ImageResponse } from "next/og";
import { fetchEventBySlug } from "@/lib/events-query";
import { decodeHtmlEntities } from "@/lib/html-utils";
import { formatDateRange } from "@/lib/event-utils";

export const runtime = "edge";
export const alt = "Cool Kids family event";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

type Props = {
  params: Promise<{ slug: string }>;
};

export default async function Image({ params }: Props) {
  const { slug } = await params;
  const event = await fetchEventBySlug(slug);
  const name = event ? decodeHtmlEntities(event.name) : "Family event";
  const venue = event?.venue
    ? `${event.venue.name}, ${event.venue.city}`
    : "Cherokee County & North Georgia";
  const when = event ? formatDateRange(event.start_date, event.end_date) : "";
  const cost = event?.is_free ? "FREE" : event?.cost || "";

  return new ImageResponse(
    (
      <div
        style={{
          background: "linear-gradient(135deg, #1e1b4b 0%, #312e81 40%, #4338ca 100%)",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          color: "white",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: "#fbbf24" }}>
          * CoolKids
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", fontSize: 56, fontWeight: 800, lineHeight: 1.15 }}>
            {name.slice(0, 80)}
          </div>
          <div style={{ display: "flex", fontSize: 28, color: "rgba(255,255,255,0.85)" }}>
            {venue}
          </div>
          <div style={{ display: "flex", gap: 24, fontSize: 24, color: "#fbbf24" }}>
            {when && <span>{when}</span>}
            {event?.start_time && <span>{event.start_time}</span>}
            {cost && <span>{cost}</span>}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 20, color: "rgba(255,255,255,0.55)" }}>
          Family events near Canton, GA · cool-kids.io
        </div>
      </div>
    ),
    { ...size }
  );
}
