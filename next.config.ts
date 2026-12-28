import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep Playwright out of the Vercel serverless bundle. Chromium is only
  // launched from the CLI / GitHub Actions scrape path.
  serverExternalPackages: ["playwright-core"],
};

export default nextConfig;
