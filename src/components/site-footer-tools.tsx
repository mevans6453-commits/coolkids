"use client";

import { usePathname } from "next/navigation";
import NewsletterSignup from "@/components/newsletter-signup";
import CalendarSubscribe from "@/components/calendar-subscribe";
import GrownUpsCalendarSubscribe from "@/components/grown-ups-calendar-subscribe";

export default function SiteFooterTools() {
  const pathname = usePathname();
  const grownUps = pathname === "/grown-ups" || pathname.startsWith("/grown-ups/");

  if (grownUps) {
    return (
      <div className="mb-8">
        <GrownUpsCalendarSubscribe compact />
      </div>
    );
  }

  return (
    <div className="mb-8 grid gap-4 lg:grid-cols-2">
      <NewsletterSignup source="footer" compact />
      <CalendarSubscribe compact />
    </div>
  );
}
