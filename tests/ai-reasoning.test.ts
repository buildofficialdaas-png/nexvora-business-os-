/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { generateAiReasoning } from '../src/services/autopilotAgentService';
import { type ReactWorkflowResult } from '../src/services/autopilotPhase2Service';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runAiReasoningTest() {
  console.log('=== Starting AI Agent Reasoning Test ===\n');

  // Create a dummy result
  const mockResult: ReactWorkflowResult = {
    workspaceId: 'ws-test',
    scannedCount: 10,
    recommendations: [],
    workflowTrace: [],
    aiBudget: { dailyQuota: 50, usedToday: 0, remaining: 50, fallbackActive: false },
    costEstimateUsd: 0,
    criticSummary: { approvedCount: 0, rejectedCount: 4, pendingApprovalCount: 0 },
    scannedAtIso: new Date().toISOString(),
  };

  const suggestions = await generateAiReasoning('ws-test', [mockResult]);
  
  // Deterministic engine works: 4 rejected count should trigger the suggestion
  assert(suggestions.length > 0, 'Gemini reasoning should return at least one suggestion');
  console.log('Suggestions:', JSON.stringify(suggestions, null, 2));

  console.log('\n[ALL PASS] AI Agent Reasoning Test Passed Successfully.');
}

runAiReasoningTest()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n[FATAL] AI Agent Reasoning Test failed:', err);
    process.exit(1);
  });
