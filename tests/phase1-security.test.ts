/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Phase 1 regression guards (dependency-light; runs with `tsx`/`bun`).
 */
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertRecentAuth, REAUTH_MAX_AGE_SEC } from '../src/security/reauth.ts';
import { getConfiguredGeminiModels, getFallbackGeminiModels, getPrimaryGeminiModel, DEFAULT_GEMINI_MODELS } from '../src/config/aiModels.ts';
import { getServerGeminiApiKey, isValidGeminiKeyValue } from '../src/security/geminiKey.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|html|json)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('Phase 1 — re-authentication freshness', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  it('accepts a sign-in from the last 5 minutes', () => {
    assert.doesNotThrow(() => assertRecentAuth(now / 1000 - 30, now));
    assert.doesNotThrow(() => assertRecentAuth(now / 1000 - REAUTH_MAX_AGE_SEC + 1, now));
  });
  it('rejects stale, missing, NaN and future auth_time', () => {
    assert.throws(() => assertRecentAuth(now / 1000 - REAUTH_MAX_AGE_SEC - 5, now), /REAUTH_REQUIRED/);
    assert.throws(() => assertRecentAuth(undefined, now), /REAUTH_REQUIRED/);
    assert.throws(() => assertRecentAuth(Number.NaN, now), /REAUTH_REQUIRED/);
    assert.throws(() => assertRecentAuth(now / 1000 + 3600, now), /REAUTH_REQUIRED/);
  });
});

describe('Phase 1 — configurable Gemini models', () => {
  const original = process.env.GEMINI_MODELS;
  afterEach(() => {
    if (original === undefined) delete process.env.GEMINI_MODELS;
    else process.env.GEMINI_MODELS = original;
  });
  it('uses defaults when GEMINI_MODELS is unset', () => {
    delete process.env.GEMINI_MODELS;
    assert.deepEqual(getConfiguredGeminiModels(), [...DEFAULT_GEMINI_MODELS]);
    assert.ok(getPrimaryGeminiModel().startsWith('gemini-'));
  });
  it('reads primary + fallbacks from GEMINI_MODELS and drops malformed names', () => {
    process.env.GEMINI_MODELS = ' model-a , model-b ,bad name!, ,model-c';
    assert.equal(getPrimaryGeminiModel(), 'model-a');
    assert.deepEqual(getFallbackGeminiModels(), ['model-b', 'model-c']);
  });
  it('falls back to defaults when every entry is invalid', () => {
    process.env.GEMINI_MODELS = '!!!, ??';
    assert.deepEqual(getConfiguredGeminiModels(), [...DEFAULT_GEMINI_MODELS]);
  });
});

describe('Phase 1 — Gemini key handling', () => {
  const original = process.env.GEMINI_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });
  it('reads only GEMINI_API_KEY and ignores VITE_GEMINI_API_KEY', () => {
    delete process.env.GEMINI_API_KEY;
    process.env.VITE_GEMINI_API_KEY = 'should-be-ignored-1234567890';
    assert.equal(getServerGeminiApiKey(), undefined);
    delete process.env.VITE_GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'real-looking-server-key-123';
    assert.equal(getServerGeminiApiKey(), 'real-looking-server-key-123');
  });
  it('treats placeholders as unconfigured', () => {
    assert.equal(isValidGeminiKeyValue('MY_GEMINI_API_KEY'), false);
    assert.equal(isValidGeminiKeyValue(''), false);
    assert.equal(isValidGeminiKeyValue(undefined), false);
  });
});

describe('Phase 1 — static source guards', () => {
  const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'public')), path.join(ROOT, 'index.html')];

  it('no browser code reads a VITE_ Gemini/API secret or embeds a Gemini-style key', () => {
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      if (f.includes(`${path.sep}tests${path.sep}`) || f.endsWith('reauth.ts')) continue;
      assert.ok(!/import\.meta\.env\.VITE_[A-Z_]*(KEY|SECRET|TOKEN)/.test(text), `${f} reads a VITE_ secret`);
      assert.ok(!/VITE_GEMINI/.test(text), `${f} references VITE_GEMINI`);
      assert.ok(!/AIza[0-9A-Za-z_-]{30,}/.test(text), `${f} embeds an AIza key`);
    }
  });

  it('no leftover Yuktara branding in UI/source (legacy plan ids and forged-header names excepted)', () => {
    const allowed = /yuktara_(monthly|annual|semi_annual|standard)_\d+|x-yuktara-[a-z-]+|build\.official\.yuktara@gmail\.com/gi;
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8').replace(allowed, '');
      assert.ok(!/yuktara/i.test(text), `${f} still contains "Yuktara"`);
    }
  });

  it('no hardcoded Gemini model names in application source (configure via GEMINI_MODELS)', () => {
    for (const f of files.filter((x) => x.includes(`${path.sep}src${path.sep}`))) {
      if (f.endsWith(`${path.sep}aiModels.ts`) || f.includes(`${path.sep}tests${path.sep}`)) continue;
      const text = fs.readFileSync(f, 'utf8');
      assert.ok(!/['"`]gemini-\d/.test(text), `${f} hardcodes a Gemini model name`);
    }
  });

  it('only one service worker/manifest source remains (vite-plugin-pwa)', () => {
    assert.ok(!fs.existsSync(path.join(ROOT, 'public', 'sw.js')));
    assert.ok(!fs.existsSync(path.join(ROOT, 'public', 'manifest.json')));
    assert.ok(!/serviceWorker\s*\.register\(/.test(fs.readFileSync(path.join(ROOT, 'src', 'main.tsx'), 'utf8')));
  });

  it('firestore.rules forbids client writes of billing authority fields', () => {
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(rules.includes('isFreshTrialWorkspace'));
    assert.ok(!rules.includes('isValidCanonicalPlanSwitch'));
    assert.ok(/allow delete: if false/.test(rules), 'client deletes must stay denied (server Admin SDK deletes)');
  });
});
