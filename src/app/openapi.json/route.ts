import { buildOpenApiDocument } from "@/lib/bot-api/openapi";

export const revalidate = 3600;

export function GET() {
  return Response.json(buildOpenApiDocument(), {
    headers: {
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
