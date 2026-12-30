/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI } from '@google/genai';
import { getServerGeminiApiKey } from '../security/geminiKey.ts';
import { getConfiguredGeminiModels } from '../config/aiModels.ts';
import type { User } from 'firebase/auth';
import { NexvoraAppError } from '../lib/errors.ts';
import { auth } from '../lib/firebase.ts';
import type { TenantSecurityContext, WorkspaceRecord } from '../types/domain.ts';
import { recordAiUsageEvent, canPerformAiAction, DAILY_TOKEN_LIMIT } from './aiUsageCostService.ts';

export interface AiExecutionOptions {
  model?: string;
  candidateModels?: string[];
  featureCategory?: string;
  temperature?: number;
  maxOutputTokens?: number;
  records?: WorkspaceRecord[];
  referenceTimeMs?: number;
  user?: User | null;
}

export interface AiExecutionResult {
  text: string;
  modelUsed: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  success: boolean;
  isFallback: boolean;
  errorMessage?: string;
}

export function logAiDiagnosticDetails(params: {
  workspaceId: string;
  model: string;
  promptLength: number;
  response: any;
  latencyMs: number;
  success: boolean;
  error?: string;
}): void {
  const candidates = params.response?.candidates || [];
  const firstCandidate = candidates[0] || {};
  const finishReason = firstCandidate.finishReason || 'UNKNOWN';
  const usage = params.response?.usageMetadata || {};
  const promptTokens = usage.promptTokenCount ?? Math.max(10, Math.round(params.promptLength / 4));
  const candidateTokens = usage.candidatesTokenCount ?? 0;

  console.info(`[AI Diagnostic Log] Workspace: ${params.workspaceId} | Model: ${params.model} | Success: ${params.success} | Latency: ${params.latencyMs}ms`);
  console.info(`[AI Diagnostic Details] FinishReason: ${finishReason} | PromptTokens: ${promptTokens} | CandidateTokens: ${candidateTokens} | Error: ${params.error || 'None'}`);
  console.info(`[AI Candidate Structure]`, JSON.stringify({
    finishReason,
    hasContent: Boolean(firstCandidate.content),
    partsCount: firstCandidate.content?.parts?.length || 0,
    safetyRatings: firstCandidate.safetyRatings || [],
  }, null, 2));
}

/**
 * Centralized AI Execution Gateway.
 * Routes all AI requests across Nexvora, enforces workspace daily token limits (50,000 tokens),
 * handles candidate model fallback, measures latency, tracks token usage, and records cost authoritatively.
 */
export async function executeCentralizedAiQuery(
  ctx: TenantSecurityContext,
  prompt: string,
  options?: AiExecutionOptions
): Promise<AiExecutionResult> {
  // Model names come from server config (GEMINI_MODELS env), never hardcoded per call site.
  const configuredModels = getConfiguredGeminiModels();
  const primaryModel = options?.model || configuredModels[0];
  const candidateModels = Array.from(new Set(
    options?.candidateModels && options.candidateModels.length > 0
      ? options.candidateModels
      : [primaryModel, ...configuredModels]
  ));
  const category = options?.featureCategory || 'General Assistance';
  const startTime = Date.now();

  // 1. Browser Runtime Proxy: Forward through secure server endpoint with Bearer auth
  if (typeof window !== 'undefined') {
    try {
      const activeUser = options?.user ?? auth.currentUser;
      let token = await activeUser?.getIdToken().catch(() => undefined);
      if (!token) {
        throw new NexvoraAppError(
          'AUTH_REQUIRED',
          'Authentication required. Please sign in with Firebase Authentication first.'
        );
      }

      const postAiQuery = (idToken: string) =>
        fetch('/api/v1/ai/query', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-nexvora-workspace-id': ctx.workspaceId,
            'Authorization': `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            workspaceId: ctx.workspaceId,
            prompt,
            featureCategory: category,
            temperature: options?.temperature,
            maxOutputTokens: options?.maxOutputTokens,
          }),
        });

      let res = await postAiQuery(token);
      if (res.status === 401 && activeUser) {
        const refreshed = await activeUser.getIdToken(true).catch(() => null);
        if (refreshed && refreshed !== token) {
          token = refreshed;
          res = await postAiQuery(token);
        }
      }

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        if (res.status === 429) {
          return {
            text: `[Quota Exceeded] Daily AI token limit (${DAILY_TOKEN_LIMIT.toLocaleString()} tokens) reached for workspace ${ctx.workspaceId}. Operations fall back to deterministic mode.`,
            modelUsed: primaryModel,
            inputTokens: 0,
            outputTokens: 0,
            latencyMs: Date.now() - startTime,
            success: false,
            isFallback: true,
            errorMessage: errJson.error?.message || `DAILY_QUOTA_EXCEEDED: Workspace daily AI token limit (${DAILY_TOKEN_LIMIT} tokens) reached.`,
          };
        }
        throw new Error(errJson.error?.message || `Server AI request failed with HTTP ${res.status}`);
      }

      const data = await res.json();
      return {
        text: data.text,
        modelUsed: data.modelUsed,
        inputTokens: data.inputTokens,
        outputTokens: data.outputTokens,
        latencyMs: data.latencyMs,
        success: data.success,
        isFallback: data.isFallback,
        errorMessage: data.errorMessage,
      };
    } catch (browserErr) {
      return {
        text: `[Deterministic Fallback] ${browserErr instanceof Error ? browserErr.message : String(browserErr)}`,
        modelUsed: primaryModel,
        inputTokens: Math.max(10, Math.round(prompt.length / 4)),
        outputTokens: 20,
        latencyMs: Date.now() - startTime,
        success: false,
        isFallback: true,
        errorMessage: String(browserErr),
      };
    }
  }

  // 2. Server Runtime Quota Check: Fast check via memory / authoritative daily storage
  let reservationId = '';
  let serverUsageModule: typeof import('./serverAiUsageService.ts') | null = null;
  try {
    const serverModulePath = './serverAiUsageService.ts';
    serverUsageModule = await import(/* @vite-ignore */ serverModulePath);
    const estimatedTokens = Math.max(100, Math.round(prompt.length / 4) + (options?.maxOutputTokens || 512));
    if (serverUsageModule) {
      const reservation = await serverUsageModule.reserveAiTokens(ctx.workspaceId, estimatedTokens, options?.referenceTimeMs);

      if (!reservation.allowed) {
        const quotaMsg = `[Quota Exceeded] Daily AI token limit (${DAILY_TOKEN_LIMIT.toLocaleString()} tokens) reached for workspace ${ctx.workspaceId}. Operations fall back to deterministic mode.`;
        return {
          text: quotaMsg,
          modelUsed: primaryModel,
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - startTime,
          success: false,
          isFallback: true,
          errorMessage: reservation.reason || `DAILY_QUOTA_EXCEEDED: Workspace daily AI token limit (${DAILY_TOKEN_LIMIT} tokens) reached.`,
        };
      }
      reservationId = reservation.reservationId;
    }
  } catch (quotaErr) {
    // If checking fails, enforce options?.records check
    if (options?.records && !canPerformAiAction(options.records, ctx.workspaceId, options.referenceTimeMs)) {
      return {
        text: `[Quota Exceeded] Daily AI token limit (${DAILY_TOKEN_LIMIT.toLocaleString()} tokens) reached for workspace ${ctx.workspaceId}.`,
        modelUsed: primaryModel,
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - startTime,
        success: false,
        isFallback: true,
        errorMessage: `DAILY_QUOTA_EXCEEDED: Workspace daily AI token limit (${DAILY_TOKEN_LIMIT} tokens) reached.`,
      };
    }
  }

  // 2b. Authoritative MONTHLY plan quota + per-user daily cap (server-side, Firestore-backed).
  let monthlySlotReserved = false;
  if (serverUsageModule && ctx.workspaceId) {
    const monthly = await serverUsageModule.reserveMonthlyAiQuery(ctx.workspaceId, ctx.actorUid);
    if (!monthly.allowed) {
      if (reservationId) serverUsageModule.releaseAiReservation(ctx.workspaceId, reservationId);
      return {
        text: `[Quota] ${monthly.reason || 'AI quota reached.'}`,
        modelUsed: primaryModel,
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - startTime,
        success: false,
        isFallback: true,
        errorMessage: monthly.reason || monthly.code || 'MONTHLY_QUOTA_EXCEEDED',
      };
    }
    monthlySlotReserved = true;
  }

  let responseText = '';
  let modelUsed = primaryModel;
  let inputTokens = 0;
  let outputTokens = 0;
  let success = false;
  let isFallback = false;
  let errorMessage: string | undefined;

  try {
    const apiKey = getServerGeminiApiKey();
    if (!apiKey) {
      throw new NexvoraAppError(
        'AUTH_REQUIRED',
        'Gemini API key is missing. Configure the server-side GEMINI_API_KEY environment variable.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    let lastError: unknown = null;

    for (const modelCandidate of candidateModels) {
      try {
        const callStart = Date.now();
        const generatePromise = ai.models.generateContent({
          model: modelCandidate,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            temperature: Math.min(1, Math.max(0, options?.temperature ?? 0.2)),
            maxOutputTokens: Math.min(2048, Math.max(64, options?.maxOutputTokens ?? 1024)),
          },
        });

        const timeoutMs = 10000;
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${modelCandidate} timed out after ${timeoutMs}ms`)), timeoutMs)
        );

        const response: any = await Promise.race([generatePromise, timeoutPromise]);
        const callLatency = Date.now() - callStart;

        const extractedText = typeof response?.text === 'string' && response.text.trim().length > 0
          ? response.text
          : response?.candidates?.[0]?.content?.parts?.[0]?.text || '';

        // Diagnostic logging utility
        logAiDiagnosticDetails({
          workspaceId: ctx.workspaceId,
          model: modelCandidate,
          promptLength: prompt.length,
          response,
          latencyMs: callLatency,
          success: Boolean(extractedText && extractedText.trim().length > 0),
        });

        if (extractedText && extractedText.trim().length > 0) {
          responseText = extractedText;
          modelUsed = modelCandidate;
          success = true;

          const usage = response?.usageMetadata;
          inputTokens = usage?.promptTokenCount ?? Math.max(10, Math.round(prompt.length / 4));
          outputTokens = usage?.candidatesTokenCount ?? Math.max(10, Math.round(responseText.length / 4));
          break;
        } else {
          console.warn(`[AI Diagnostic] Model ${modelCandidate} returned empty text or response structure.`);
        }
      } catch (candidateErr: any) {
        lastError = candidateErr;
        console.error(`[AI Diagnostic Error] Model ${modelCandidate} failed:`, candidateErr?.message || candidateErr);
      }
    }

    if (!success) {
      throw lastError || new Error('All AI candidate models failed or returned empty response.');
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.info(`[AI Gateway Grounded Fallback] AI unavailable, returning no-charge notice: ${errorMsg}`);

    // No canned/fabricated "AI" answer is produced. The caller receives a clear unavailable
    // notice, the call is flagged as fallback + unsuccessful, ZERO tokens are billed to the
    // workspace quota, and the reserved monthly slot is refunded below.
    responseText =
      'Nexvora AI is temporarily unavailable. No credits were used. Please try again in a few minutes.';
    modelUsed = 'nexvora-ai-unavailable';
    success = false;
    isFallback = true;
    errorMessage = errorMsg;
    inputTokens = 0;
    outputTokens = 0;
  }

  const latencyMs = Date.now() - startTime;

  if (monthlySlotReserved && serverUsageModule && (!success || isFallback)) {
    await serverUsageModule.refundMonthlyAiQuery(ctx.workspaceId, ctx.actorUid);
  }

  // Authoritative server-side settlement and audit recording
  try {
    if (serverUsageModule) {
      await serverUsageModule.commitAiUsage({
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        actorUid: ctx.actorUid,
        reservationId,
        modelName: modelUsed,
        featureCategory: category,
        promptText: prompt,
        responseText,
        inputTokens,
        outputTokens,
        latencyMs,
        success,
        errorMessage,
        referenceTimeMs: options?.referenceTimeMs,
      });
    }
  } catch (settleErr) {
    if (serverUsageModule && reservationId) {
      serverUsageModule.releaseAiReservation(ctx.workspaceId, reservationId);
    }
    console.error('[AI Gateway] Failed to commit authoritative usage:', settleErr);
  }

  return {
    text: responseText,
    modelUsed,
    inputTokens,
    outputTokens,
    latencyMs,
    success,
    isFallback,
    errorMessage,
  };
}
