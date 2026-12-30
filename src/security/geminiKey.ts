/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-only Gemini API key resolution.
 *
 * SECURITY: The Gemini key must live ONLY in the server environment as `GEMINI_API_KEY`
 * (Cloud Run Secret Manager in production). It must NEVER use a `VITE_` prefix, because Vite
 * inlines every `VITE_*` variable into the public browser bundle. All browser AI calls go through
 * the authenticated server proxy (/api/v1/ai/*).
 */

const PLACEHOLDERS = new Set(['', 'MY_GEMINI_API_KEY', 'your_api_key_here', 'YOUR_API_KEY']);

export function isValidGeminiKeyValue(value?: string | null): boolean {
  if (typeof value !== 'string') return false;
  return !PLACEHOLDERS.has(value.trim());
}

/** Returns the server-side Gemini key, or undefined when not configured. Never call from browser code. */
export function getServerGeminiApiKey(): string | undefined {
  if (typeof process === 'undefined' || !process.env) return undefined;
  const raw = process.env.GEMINI_API_KEY;
  return isValidGeminiKeyValue(raw) ? raw!.trim() : undefined;
}

export function isGeminiConfigured(): boolean {
  return getServerGeminiApiKey() !== undefined;
}
