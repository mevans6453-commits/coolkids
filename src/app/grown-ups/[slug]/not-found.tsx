import Link from "next/link";

export default function GrownUpEventNotFound() {
  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center">
      <h1 className="text-2xl font-bold text-gray-900">Event not found</h1>
      <p className="mt-3 text-gray-600">
        That Cool Parents event isn&apos;t listed, or it belongs with the family events.
      </p>
      <Link
        href="/grown-ups"
        className="mt-6 inline-flex rounded-full bg-stone-800 px-6 py-2.5 text-sm font-semibold text-white hover:bg-stone-900"
      >
        Browse Cool Parents events
      </Link>
    </div>
  );
}
