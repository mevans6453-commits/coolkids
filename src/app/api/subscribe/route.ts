import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/service";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  const wantsJson = Boolean(
    request.headers.get("accept")?.includes("application/json")
    || request.headers.get("content-type")?.includes("application/json")
  );

  const payload = await readPayload(request);
  const email = payload.email.trim().toLowerCase();
  const redirectTo = safeRedirect(payload.redirect);

  if (!EMAIL_RE.test(email) || email.length > 254) {
    return respond(request, wantsJson, redirectTo, false, "Please enter a valid email address.");
  }

  try {
    const supabase = getSignupClient();
    const { error } = await supabase.from("subscribers").insert({
      email,
      is_active: true,
    });

    if (error) {
      // Unique email: treat as already signed up so the form stays friendly.
      if (error.code === "23505" || /duplicate|unique/i.test(error.message)) {
        return respond(request, wantsJson, redirectTo, true);
      }
      console.error("[subscribe] Insert failed:", error.message);
      return respond(
        request,
        wantsJson,
        redirectTo,
        false,
        "Could not save your signup yet. Please try again later."
      );
    }

    return respond(request, wantsJson, redirectTo, true);
  } catch (err) {
    console.error("[subscribe] Unexpected error:", err);
    return respond(
      request,
      wantsJson,
      redirectTo,
      false,
      "Could not save your signup yet. Please try again later."
    );
  }
}

function getSignupClient() {
  try {
    return createServiceClient();
  } catch {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) {
      throw new Error("Supabase is not configured");
    }
    return createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
}

async function readPayload(request: NextRequest): Promise<{ email: string; redirect: string }> {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await request.json().catch(() => ({}));
    return {
      email: typeof body?.email === "string" ? body.email : "",
      redirect: typeof body?.redirect === "string" ? body.redirect : "/subscribed",
    };
  }

  const form = await request.formData().catch(() => null);
  return {
    email: String(form?.get("email") ?? ""),
    redirect: String(form?.get("redirect") ?? "/subscribed"),
  };
}

function safeRedirect(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return "/subscribed";
  return value;
}

function respond(
  request: NextRequest,
  wantsJson: boolean,
  redirectTo: string,
  ok: boolean,
  error?: string
) {
  if (wantsJson) {
    return NextResponse.json(ok ? { ok: true } : { ok: false, error }, { status: ok ? 200 : 400 });
  }

  const url = new URL(ok ? "/subscribed" : redirectTo, request.url);
  if (!ok) url.searchParams.set("subscribe_error", "1");
  return NextResponse.redirect(url, 303);
}
