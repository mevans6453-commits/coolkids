import type { Metadata, Viewport } from "next";
import Link from "next/link";
import AuthProvider from "@/components/auth-provider";
import AuthButton from "@/components/auth-button";
import DesktopNav from "@/components/desktop-nav";
import MobileNav from "@/components/mobile-nav";
import AdminMenu from "@/components/admin-menu";
import ServiceWorkerRegister from "@/components/sw-register";
import PWAInstallPrompt from "@/components/pwa-install-prompt";
import SiteFooterTools from "@/components/site-footer-tools";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#2563eb",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://cool-kids.io"),
  title: "CoolKids - Family Events in Cherokee County & North Georgia",
  description:
    "Find the best family-friendly events near Canton, GA. Farms, museums, parks, festivals, and more — personalized for your kids.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "CoolKids",
  },
  openGraph: {
    title: "CoolKids - Family Events in Cherokee County & North Georgia",
    description:
      "Hundreds of curated family events across Canton, Woodstock, Alpharetta, Roswell & Milton. Free, personalized for your kids.",
    siteName: "CoolKids",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "CoolKids - Family Events Near You",
    description:
      "Find the best family-friendly events near Canton, GA. Farms, museums, parks, festivals & more.",
  },
  icons: {
    apple: "/icons/icon-192x192.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white antialiased">
        <ServiceWorkerRegister />
        <AuthProvider>
        {/* Navigation header */}
        <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-white/95 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
            <Link href="/" className="text-2xl font-bold text-[var(--primary)]">
              CoolKids
            </Link>
            {/* Desktop nav — single row with logo */}
            <div className="hidden sm:flex items-center gap-4">
              <DesktopNav />
              <AuthButton />
              <AdminMenu />
            </div>
            {/* Mobile: auth + hamburger */}
            <div className="flex items-center gap-2 sm:hidden">
              <AuthButton />
              <AdminMenu />
              <MobileNav />
            </div>
          </div>
        </header>

        {/* Page content */}
        <main>{children}</main>

        {/* Footer */}
        <footer className="border-t border-[var(--border)] bg-gray-50 py-10">
          <div className="mx-auto max-w-6xl px-4">
            <SiteFooterTools />
            <div className="grid gap-8 sm:grid-cols-3">
              {/* Explore */}
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-900">
                  Explore
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-gray-600">
                  <li>
                    <Link href="/this-weekend" className="hover:text-[var(--primary)]">
                      This Weekend
                    </Link>
                  </li>
                  <li>
                    <Link href="/events" className="hover:text-[var(--primary)]">
                      Events
                    </Link>
                  </li>
                  <li>
                    <Link href="/venues" className="hover:text-[var(--primary)]">
                      Venues
                    </Link>
                  </li>
                  <li>
                    <Link href="/grown-ups" className="hover:text-stone-800">
                      Cool Parents
                    </Link>
                  </li>
                </ul>
              </div>
              {/* Community */}
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-900">
                  Community
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-gray-600">
                  <li>
                    <Link href="/suggest" className="hover:text-[var(--primary)]">
                      Suggest a Venue
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/subscribe"
                      className="hover:text-[var(--primary)]"
                    >
                      Sign in
                    </Link>
                  </li>
                  <li>
                    <a href="/calendar.ics" className="hover:text-[var(--primary)]">
                      Calendar feed
                    </a>
                  </li>
                  <li>
                    <a href="/grown-ups/calendar.ics" className="hover:text-stone-800">
                      Cool Parents calendar
                    </a>
                  </li>
                </ul>
              </div>
              {/* About */}
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-900">
                  About
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-gray-600">
                  <li>
                    <a
                      href="https://github.com/mevans6453-commits/coolkids"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[var(--primary)]"
                    >
                      Open Source on GitHub
                    </a>
                  </li>
                </ul>
              </div>
            </div>
            <div className="mt-8 border-t border-gray-200 pt-6 text-center text-sm text-gray-500">
              <p>CoolKids — Family events in Cherokee County & North Georgia</p>
              <p className="mt-1">Built with ❤️ for local families</p>
            </div>
          </div>
        </footer>
        <PWAInstallPrompt />
        </AuthProvider>
      </body>
    </html>
  );
}
