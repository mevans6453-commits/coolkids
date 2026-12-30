import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { GET as cleanupGet } from "@/app/api/cron/cleanup/route";

function readRepoFile(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

describe("event deletion guards", () => {
  const originalSecret = process.env.CRON_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("never deletes from the cleanup cron, even with a valid secret", async () => {
    process.env.CRON_SECRET = "test-secret";
    const request = new NextRequest("http://localhost/api/cron/cleanup", {
      headers: { authorization: "Bearer test-secret" },
    });

    const response = await cleanupGet(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      disabled: true,
      events_deleted: 0,
      scrape_runs_deleted: 0,
    });
  });

  it("rejects cleanup calls without the cron secret", async () => {
    process.env.CRON_SECRET = "test-secret";
    const request = new NextRequest("http://localhost/api/cron/cleanup");
    const response = await cleanupGet(request);
    expect(response.status).toBe(401);
  });

  it("does not delete events from cleanup or the scrape engine", () => {
    const cleanup = readRepoFile("src/app/api/cron/cleanup/route.ts");
    const engine = readRepoFile("src/scrapers/scrape-engine.ts");

    expect(cleanup).not.toMatch(/\.delete\(/);
    expect(engine).not.toMatch(/\.from\("events"\)[\s\S]*\.delete\(/);
    expect(engine).toContain("Skipping deletion of individual entries");
  });
});
