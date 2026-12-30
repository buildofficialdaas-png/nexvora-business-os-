/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ReactWorkflowResult } from './autopilotPhase2Service.ts';
import { type ImprovementProposal } from './autopilotImprovementService.ts';
import { executeCentralizedAiQuery } from './aiExecutionGatewayService.ts';
import type { TenantSecurityContext } from '../types/domain.ts';

export interface AgenticImprovementSuggestion {
  proposal: Omit<ImprovementProposal, 'id' | 'workspaceId' | 'status' | 'createdAt'>;
  confidenceImprovement: number;
}

/**
 * Analyzes previous REaCT workflow results to suggest agentic prompt/rule refinements.
 */
export function analyzeAutopilotPerformance(
  workspaceId: string,
  history: ReactWorkflowResult[]
): AgenticImprovementSuggestion[] {
  const suggestions: AgenticImprovementSuggestion[] = [];
  
  if (!history || history.length === 0) return suggestions;

  const latest = history[history.length - 1];
  if (!latest) return suggestions;

  // Analyze if the Critic rejected similar proposals repeatedly
  const rejectedCount = latest.criticSummary?.rejectedCount || 0;
  if (rejectedCount >= 2) {
    suggestions.push({
      proposal: {
        proposalType: 'priority_override',
        parameter: 'autopilot.critic.strictness',
        newValue: 'high',
        reasoningGap: `Critic rejected ${rejectedCount} proposals in recent workflow execution, indicating aggressive proposals or loose validation rules.`,
        evidenceTraceId: `deterministic:critic:${(latest.workflowTrace?.[latest.workflowTrace.length - 1]?.details || 'n/a').slice(0, 80)}`,
      },
      confidenceImprovement: 0.15,
    });
  }

  return suggestions;
}

export async function generateAiReasoning(
  workspaceId: string,
  history: ReactWorkflowResult[]
): Promise<AgenticImprovementSuggestion[]> {
  if (!history || history.length === 0) return [];

  const latest = history[history.length - 1];
  if (!latest) return analyzeAutopilotPerformance(workspaceId, history);

  const mockCtx: TenantSecurityContext = {
    workspaceId,
    ownerId: 'sys_autopilot',
    actorUid: 'sys_autopilot',
    actorName: 'Autopilot Agent',
    actorEmail: 'autopilot@nexvora.local',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const prompt = `You are an AI Business Analyst for Nexvora. Analyze the following autopilot workflow history and suggest prioritized improvements.
  
  Workflow Results: ${JSON.stringify(latest)}
  
  Suggest improvements in JSON format: { "suggestions": [{ "proposal": { "proposalType": "threshold_adjustment" | "priority_override", "parameter": string, "newValue": string | number, "reasoningGap": string }, "confidenceImprovement": number }] }`;

  const aiResult = await executeCentralizedAiQuery(mockCtx, prompt, {
    featureCategory: 'Autopilot Agent Reasoning',
  });

  if (aiResult.success && aiResult.text.includes('{')) {
    try {
      const jsonMatch = aiResult.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.suggestions)) {
          const validated: AgenticImprovementSuggestion[] = [];
          for (const item of parsed.suggestions) {
            const prop = item?.proposal;
            if (
              prop &&
              (prop.proposalType === 'threshold_adjustment' || prop.proposalType === 'priority_override') &&
              typeof prop.parameter === 'string' &&
              prop.parameter.trim().length > 0 &&
              (typeof prop.newValue === 'string' || typeof prop.newValue === 'number') &&
              typeof prop.reasoningGap === 'string'
            ) {
              const confidence = typeof item.confidenceImprovement === 'number'
                ? Math.min(1, Math.max(0, item.confidenceImprovement))
                : 0.1;
              validated.push({
                proposal: {
                  proposalType: prop.proposalType,
                  parameter: prop.parameter.trim().slice(0, 100),
                  newValue: prop.newValue,
                  reasoningGap: prop.reasoningGap.trim().slice(0, 500),
                  evidenceTraceId: `gemini:${aiResult.modelUsed}:${Date.now()}`,
                },
                confidenceImprovement: confidence,
              });
            }
          }
          if (validated.length > 0) {
            return validated;
          }
        }
      }
    } catch {
      // Malformed JSON parsing fallback
    }
  }

  // Safe fallback to deterministic analysis if model call, timeout, or validation fails
  return analyzeAutopilotPerformance(workspaceId, history);
}

