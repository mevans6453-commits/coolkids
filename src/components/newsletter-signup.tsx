"use client";

import { useState, type FormEvent } from "react";

type Props = {
  source: string;
  redirectTo?: string;
  heading?: string;
  compact?: boolean;
};

export default function NewsletterSignup({
  source,
  redirectTo = "/subscribed",
  heading = "Get this weekend's best kid events every Thursday",
  compact = false,
}: Props) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("saving");
    setMessage("");
    try {
      const response = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, redirect: redirectTo, source }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) {
        setStatus("error");
        setMessage(result?.error || "Could not save your signup yet. Please try again later.");
        return;
      }
      setStatus("done");
      setMessage("You're on the list. We saved your email for the Thursday weekend roundup.");
    } catch {
      setStatus("error");
      setMessage("Could not save your signup yet. Please try again later.");
    }
  }

  if (status === "done") {
    return (
      <div className={`rounded-xl border border-green-100 bg-green-50 ${compact ? "p-3" : "p-4"}`}>
        <p className="text-sm font-medium text-green-800">{message}</p>
      </div>
    );
  }

  return (
    <form
      action="/api/subscribe"
      method="post"
      onSubmit={onSubmit}
      className={`rounded-xl border border-gray-200 bg-white ${compact ? "p-3" : "p-4 sm:p-5"}`}
    >
      <input type="hidden" name="redirect" value={redirectTo} />
      <input type="hidden" name="source" value={source} />
      <p className={`font-semibold text-gray-900 ${compact ? "text-sm" : "text-base"}`}>{heading}</p>
      <p className="mt-1 text-sm text-gray-500">
        Free email list for local families. No spam, and nothing is sent yet.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor={`newsletter-email-${source}`}>
          Email address
        </label>
        <input
          id={`newsletter-email-${source}`}
          type="email"
          name="email"
          required
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          className="min-h-[44px] w-full flex-1 rounded-lg border border-gray-300 px-3 py-2 text-base text-gray-900 focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
        />
        <button
          type="submit"
          disabled={status === "saving"}
          className="min-h-[44px] rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {status === "saving" ? "Saving..." : "Sign up"}
        </button>
      </div>
      {status === "error" && (
        <p className="mt-2 text-sm text-red-600">{message}</p>
      )}
    </form>
  );
}
