/**
 * Cron authentication.
 *
 * Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` when CRON_SECRET
 * is set on the project. Do not trust `x-vercel-cron` alone — that header
 * can be forged by anyone who can hit the route.
 */
export function verifyCronAuth(request: { headers: { get(name: string): string | null } }): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;

  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${cronSecret}`;
}
