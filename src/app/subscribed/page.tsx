import Link from "next/link";

export const metadata = {
  title: "You're on the list - Cool Kids",
  description: "Thanks for signing up for Cool Kids weekend event notes.",
  robots: { index: false, follow: false },
};

export default function SubscribedPage() {
  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center">
      <h1 className="text-3xl font-bold text-gray-900">You&apos;re on the list</h1>
      <p className="mt-3 text-gray-600">
        Thanks for signing up. We&apos;ll save your email for the Thursday weekend roundup.
        Nothing is emailed yet — we&apos;re only collecting signups for now.
      </p>
      <Link
        href="/this-weekend"
        className="mt-6 inline-flex rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
      >
        See this weekend
      </Link>
    </div>
  );
}
