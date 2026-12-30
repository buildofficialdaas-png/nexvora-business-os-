/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * NEXVORA ERP — Dedicated Server-Side Gemini AI Service
 * Connects securely to the backend /api/v1/ai/assist proxy.
 * Never executes the Gemini SDK directly on the client to protect API keys.
 */

import type { User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import type { WorkspaceRecord, WorkspaceRole, AiCreationProposal } from '../types/domain';

export interface AskAiAssistantOptions {
  prompt: string;
  workspaceId: string;
  actorRole: WorkspaceRole;
  businessType: string;
  records?: WorkspaceRecord[];
  user?: User | null;
}

export interface AiAssistantResponse {
  ok: boolean;
  configured: boolean;
  isLiveAi: boolean;
  answer: string;
  notice?: string;
  actionProposal?: AiCreationProposal | null;
  error?: {
    code: string;
    message: string;
  };
}

/**
 * Checks server health to determine whether the server-side GEMINI_API_KEY is configured.
 * The browser never holds or reads any Gemini key.
 */
export async function checkAiProviderStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/v1/health');
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.boundary?.aiProvider?.configured);
  } catch {
    return false;
  }
}

/**
 * Sends a query to the server-side Gemini AI Copilot endpoint.
 * Real Firestore records are summarized and securely grounded on the server.
 */
export async function askAiAssistant(options: AskAiAssistantOptions): Promise<AiAssistantResponse> {
  const { prompt, workspaceId, actorRole, businessType, records = [], user } = options;

  if (!prompt || prompt.trim().length === 0) {
    return {
      ok: false,
      configured: false,
      isLiveAi: false,
      answer: 'Please enter a question or command for the AI Assistant.',
    };
  }

  // Extract real Firestore records context
  const contextSummary = records.length === 0
    ? 'No records present in this workspace snapshot.'
    : records
        .slice(0, 40)
        .map(
          (r) =>
            `[${r.module.toUpperCase()} ${r.code}] ${r.title} | Status: ${r.status} | Amt: ${r.amount || 0} | Tax: ${r.taxAmount || 0} | Qty: ${r.quantity || 0} | Bal: ${r.balance || 0} | Party: ${r.partyName || 'N/A'}`
        )
        .join('\n');

  try {
    const activeUser = user ?? auth.currentUser;
    let token = await activeUser?.getIdToken().catch(() => undefined);
    if (!token) {
      return {
        ok: false,
        configured: false,
        isLiveAi: false,
        answer: 'Authentication required. Please sign in to your NEXVORA workspace first.',
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Authentication required. No active Firebase ID token available.',
        },
      };
    }

    const callEndpoint = (idToken: string) =>
      fetch('/api/v1/ai/assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
          'x-nexvora-workspace-id': workspaceId,
        },
        body: JSON.stringify({
          workspaceId,
          actorRole,
          businessType,
          prompt: prompt.trim(),
          contextSummary,
        }),
      });

    let response = await callEndpoint(token);

    // Retry once with force-refreshed Firebase ID token if 401 returned (e.g. token rotation / clock skew)
    if (response.status === 401 && activeUser) {
      const refreshedToken = await activeUser.getIdToken(true).catch(() => null);
      if (refreshedToken && refreshedToken !== token) {
        token = refreshedToken;
        response = await callEndpoint(token);
      }
    }

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const serverMsg = errJson?.error?.message;
      if (response.status === 401) {
        return {
          ok: false,
          configured: false,
          isLiveAi: false,
          answer: serverMsg || 'Authentication required. Please ensure you are logged into your NEXVORA workspace.',
          error: errJson?.error || {
            code: 'AUTH_REQUIRED',
            message: serverMsg || 'Authentication required.',
          },
        };
      }
      if (response.status === 429) {
        return {
          ok: false,
          configured: true,
          isLiveAi: false,
          answer: serverMsg || 'Daily AI rate limit reached. Please wait before asking another question.',
          error: errJson?.error,
        };
      }
      return {
        ok: false,
        configured: false,
        isLiveAi: false,
        answer: serverMsg || 'Server-side AI service error. Please try again.',
        error: errJson?.error,
      };
    }

    const data = await response.json();

    if (!data.configured) {
      const missingKeyMsg =
        'AI Assistant is not available right now: the AI service has not been configured by the platform owner yet.';
      return {
        ok: false,
        configured: false,
        isLiveAi: false,
        answer: data.answer || missingKeyMsg,
        notice: data.notice || missingKeyMsg,
        error: data.error || {
          code: 'GEMINI_KEY_UNCONFIGURED',
          message: missingKeyMsg,
        },
      };
    }

    return {
      ok: true,
      configured: true,
      isLiveAi: Boolean(data.isLiveAi),
      answer: data.answer || 'No response returned.',
      notice: data.notice,
      actionProposal: data.actionProposal || null,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      isLiveAi: false,
      answer: 'Network error. Please check your internet connection and try again.',
    };
  }
}
