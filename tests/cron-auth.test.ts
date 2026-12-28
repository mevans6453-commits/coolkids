import { afterEach, describe, expect, it } from "vitest";
import { verifyCronAuth } from "@/lib/cron-auth";

function requestWith(headers: Record<string, string>) {
  return {
    headers: {
      get(name: string) {
        return headers[name.toLowerCase()] ?? headers[name] ?? null;
      },
    },
  };
}

describe("verifyCronAuth", () => {
  const original = process.env.CRON_SECRET;

  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("accepts Authorization Bearer CRON_SECRET", () => {
    process.env.CRON_SECRET = "test-secret";
    expect(verifyCronAuth(requestWith({ authorization: "Bearer test-secret" }))).toBe(true);
  });

  it("rejects a bare x-vercel-cron header", () => {
    process.env.CRON_SECRET = "test-secret";
    expect(verifyCronAuth(requestWith({ "x-vercel-cron": "1" }))).toBe(false);
  });

  it("rejects a missing or wrong secret", () => {
    process.env.CRON_SECRET = "test-secret";
    expect(verifyCronAuth(requestWith({}))).toBe(false);
    expect(verifyCronAuth(requestWith({ authorization: "Bearer nope" }))).toBe(false);
  });
});
