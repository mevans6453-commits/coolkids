/**
 * Normalize venue page text and hash it so the LLM is not called twice
 * for unchanged calendars.
 */

import { createHash } from "crypto";
import { stripHtml } from "./parse-utils";

const MAX_LLM_CHARS = 12000;

/** Strip scripts, styles, tags, and leftover boilerplate, then collapse whitespace. */
export function normalizeVenueText(htmlOrText: string): string {
  const withoutNoscript = htmlOrText
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const text = stripHtml(withoutNoscript)
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, MAX_LLM_CHARS);
}

export function hashVenueContent(htmlOrText: string): string {
  return createHash("sha256").update(normalizeVenueText(htmlOrText), "utf8").digest("hex");
}

export function contentHashUnchanged(
  currentHash: string,
  previousHash: string | null | undefined
): boolean {
  return Boolean(previousHash) && previousHash === currentHash;
}
