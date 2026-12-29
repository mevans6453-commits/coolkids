"use client";

import Link from "next/link";

export default function DesktopNav() {
  return (
    <nav className="hidden items-center gap-6 text-sm font-medium sm:flex">
      <Link href="/events" className="text-gray-600 hover:text-[var(--primary)]">
        Events
      </Link>
      <a href="/this-weekend" className="text-gray-600 hover:text-[var(--primary)]">
        This Weekend
      </a>
      <a href="/venues" className="text-gray-600 hover:text-[var(--primary)]">
        Venues
      </a>
      <a href="/suggest" className="text-gray-600 hover:text-[var(--primary)]">
        Suggest
      </a>
    </nav>
  );
}
