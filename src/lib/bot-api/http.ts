import { NextResponse } from "next/server";

export const BOT_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
) {
  return NextResponse.json(body, {
    status,
    headers: {
      ...BOT_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {}
) {
  return jsonResponse({ ok: false, error, ...extra }, status, extraHeaders);
}

export function optionsResponse() {
  return new NextResponse(null, {
    status: 204,
    headers: BOT_CORS_HEADERS,
  });
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
