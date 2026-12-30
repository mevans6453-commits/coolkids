type SupabaseLikeError = {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
};

export type LoggedSupabaseFailure = {
  status: number | null;
  statusText: string | null;
  code: string | null;
  message: string | null;
  details: string | null;
  hint: string | null;
};

export function describeSupabaseFailure(
  error: SupabaseLikeError | null | undefined,
  status?: number | null,
  statusText?: string | null
): LoggedSupabaseFailure {
  return {
    status: status ?? null,
    statusText: statusText ?? null,
    code: error?.code ?? null,
    message: error?.message?.trim() ? error.message : null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
  };
}

export function formatSupabaseFailure(failure: LoggedSupabaseFailure): string {
  const parts = [
    failure.status != null ? `HTTP ${failure.status}` : null,
    failure.statusText || null,
    failure.code ? `code ${failure.code}` : null,
    failure.message,
    failure.details,
    failure.hint,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" | ") : "unknown database error";
}

export function throwSupabaseFailure(
  label: string,
  error: SupabaseLikeError | null | undefined,
  status?: number | null,
  statusText?: string | null
): never {
  const failure = describeSupabaseFailure(error, status, statusText);
  console.error(`[bot-submit] ${label}:`, failure);
  throw new Error(`${label}: ${formatSupabaseFailure(failure)}`);
}
