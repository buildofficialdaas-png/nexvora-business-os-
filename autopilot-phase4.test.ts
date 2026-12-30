/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  proposeImprovement,
  getWorkspaceProposals,
  updateProposalStatus,
} from './src/services/autopilotImprovementService';
import { TenantSecurityContext } from './src/types/domain';
import { enableInMemoryFirestoreTestStore } from './src/lib/firebase';

const TARGET_WS = 'ws-phase4-tenant-01';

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

describe('Nexvora Business Autopilot Phase 4 — Agentic Improvement & Safe Learning', () => {
  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
  });

  it('1. Safe Learning: Stores improvement proposals with workspace isolation', async () => {
    const proposal = await proposeImprovement(testContext, TARGET_WS, {
      proposalType: 'threshold_adjustment',
      parameter: 'inventory.minThreshold',
      newValue: 15,
      reasoningGap: 'Current threshold is too low for high-velocity SKUs.',
      evidenceTraceId: 'trace-001',
    });

    assert.equal(proposal.workspaceId, TARGET_WS);
    assert.equal(proposal.status, 'Proposed');

    const proposals = await getWorkspaceProposals(testContext, TARGET_WS);
    assert.equal(proposals.length, 1);
    assert.equal(proposals[0].id, proposal.id);
  });

  it('2. Safe Learning: Supports Approve/Reject workflow', async () => {
    const proposal = await proposeImprovement(testContext, TARGET_WS, {
        proposalType: 'priority_override',
        parameter: 'autopilot.critic.strictness',
        newValue: 'high',
        reasoningGap: 'Aggressive critic.',
        evidenceTraceId: 'trace-002',
    });

    // Approve
    await updateProposalStatus(testContext, TARGET_WS, proposal.id, 'Approved');
    let proposals = await getWorkspaceProposals(testContext, TARGET_WS);
    assert.equal(proposals[0].status, 'Approved');

    // Reject
    await updateProposalStatus(testContext, TARGET_WS, proposal.id, 'Rejected');
    proposals = await getWorkspaceProposals(testContext, TARGET_WS);
    assert.equal(proposals[0].status, 'Rejected');
  });

  it('3. Safe Learning: Applies approved parameters to scanning logic', async () => {
    // 1. Propose threshold change
    await proposeImprovement(testContext, TARGET_WS, {
        proposalType: 'threshold_adjustment',
        parameter: 'inventory.minThreshold',
        newValue: 20,
        reasoningGap: 'Higher buffer needed.',
        evidenceTraceId: 'trace-003',
    });

    const proposals = await getWorkspaceProposals(testContext, TARGET_WS);
    const propId = proposals[0].id;

    // 2. Approve it
    await updateProposalStatus(testContext, TARGET_WS, propId, 'Approved');

    // 3. Verify parameters fetcher
    const { getApprovedParameters } = await import('./src/services/autopilotImprovementService');
    const params = await getApprovedParameters(testContext, TARGET_WS);
    assert.equal(params['inventory.minThreshold'], 20);

    // 4. Verify scanner uses it
    const { detectAutopilotOpportunities } = await import('./src/services/autopilotCore');
    const records = [
      {
        recordId: 'p1',
        workspaceId: TARGET_WS,
        module: 'product',
        code: 'SKU-01',
        title: 'Product 1',
        quantity: 15, // Below new threshold (20), but above default (5)
        minThreshold: 5,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
    ] as any;

    const findings = detectAutopilotOpportunities(records, TARGET_WS, Date.now(), params);
    const lowStock = findings.find(f => f.findingType === 'low_stock');
    assert.ok(lowStock, 'Should detect low stock with applied threshold of 20');
  });
});
