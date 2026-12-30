/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora AI model configuration (server-side).
 *
 * Model names are configurable WITHOUT a code change via the GEMINI_MODELS environment variable
 * (comma-separated, first = primary, rest = fallbacks), e.g.
 *   GEMINI_MODELS=gemini-3.8-flash,gemini-3.5-flash-lite
 * so a retired/renamed Gemini model never requires a redeploy of code.
 */

export const DEFAULT_GEMINI_MODELS: readonly string[] = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];

export function getConfiguredGeminiModels(): string[] {
  const raw = typeof process !== 'undefined' ? process.env?.GEMINI_MODELS : undefined;
  if (typeof raw === 'string') {
    const parsed = raw
      .split(',')
      .map((m) => m.trim())
      .filter((m) => /^[a-zA-Z0-9._\-]{3,64}$/.test(m));
    if (parsed.length > 0) return parsed;
  }
  return [...DEFAULT_GEMINI_MODELS];
}

export function getPrimaryGeminiModel(): string {
  return getConfiguredGeminiModels()[0];
}

export function getFallbackGeminiModels(): string[] {
  return getConfiguredGeminiModels().slice(1);
}
