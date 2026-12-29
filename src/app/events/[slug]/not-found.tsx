import Link from "next/link";

export default function EventNotFound() {
  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center">
      <h1 className="text-2xl font-bold text-gray-900">Event not found</h1>
      <p className="mt-3 text-gray-600">
        That event isn&apos;t on Cool Kids, or it isn&apos;t listed for families.
      </p>
      <Link
        href="/events"
        className="mt-6 inline-flex rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
      >
        Browse events
      </Link>
    </div>
  );
}
