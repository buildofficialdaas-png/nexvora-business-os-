/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  runAutopilotPhase2ReactWorkflow,
} from './src/services/autopilotPhase2Service';
import {
  analyzeAutopilotPerformance,
} from './src/services/autopilotAgentService';
import { BUSINESS_TYPE_CATALOG, registerBusinessType } from './src/config/businessTypes';
import { createSecureWorkspaceDocument } from './src/services/secureDocumentService';
import type { TenantSecurityContext, WorkspaceRecord } from './src/types/domain';
import { enableInMemoryFirestoreTestStore } from './src/lib/firebase';

const TARGET_WS = 'ws-phase3-tenant-01';

const testContext: TenantSecurityContext = {
  workspaceId: TARGET_WS,
  ownerId: 'usr-owner-01',
  actorUid: 'usr-owner-01',
  actorName: 'Operator Alice',
  actorEmail: 'alice@nexvora.local',
  actorRole: 'owner',
  subscriptionStatus: 'active',
  isReadOnly: false,
};

describe('Nexvora Business Autopilot Phase 3 — Agentic BI, Extensibility & Cost', () => {
  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
  });

  it('1. Agentic Improvement: Analyzes workflow history for prompt refinements', async () => {
    const mockWorkflowResult = {
      workspaceId: TARGET_WS,
      scannedCount: 10,
      recommendations: [],
      workflowTrace: [],
      aiBudget: { dailyQuota: 50, usedToday: 10, remaining: 40, fallbackActive: false },
      costEstimateUsd: 0.0001,
      criticSummary: { approvedCount: 0, rejectedCount: 5, pendingApprovalCount: 0 },
      scannedAtIso: new Date().toISOString(),
    };

    const suggestions = analyzeAutopilotPerformance(TARGET_WS, [mockWorkflowResult, mockWorkflowResult]);
    assert.ok(suggestions.length > 0);
    assert.match(suggestions[0].proposal.reasoningGap, /Critic rejected/i);
  });

  it('2. Extensible Industry Intelligence: Dynamically registers a new custom business type', () => {
    const initialCount = Object.keys(BUSINESS_TYPE_CATALOG).length;
    
    registerBusinessType('custom_tech', {
      id: 'technology',
      label: 'Custom AI Co',
      code: 'CUSTOM',
      shortDescription: 'Custom AI Co',
      defaultTagline: 'Custom AI Co',
      terminology: { workspaceUnit: 'Lab' } as any,
      theme: {} as any,
      plannedModules: [],
    });

    const newCount = Object.keys(BUSINESS_TYPE_CATALOG).length;
    assert.equal(newCount, initialCount + 1);
  });

  it('3. Cost Visibility: Tracks and returns AI cost estimates per workflow execution', async () => {
    const records: WorkspaceRecord[] = [];
    const result = await runAutopilotPhase2ReactWorkflow(testContext, records, TARGET_WS);
    
    assert.ok(result.costEstimateUsd >= 0);
  });

  it('4. Secure Business Documents: Ensures isolated creation and access', async () => {
    const doc = await createSecureWorkspaceDocument(testContext, TARGET_WS, {
        title: 'Phase 3 Doc',
        downloadUrlOrData: 'data:text/plain,hello',
    });
    assert.equal(doc.workspaceId, TARGET_WS);
  });
});
