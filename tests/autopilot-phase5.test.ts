/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AutopilotActionService } from '../src/services/autopilotActionService.ts';
import {
  setServerFirestoreProvider,
  type ServerFirestoreProvider,
  type ServerNotificationWrite,
} from '../src/services/serverFirestoreRegistry.ts';
import type {
  WorkspaceRecord,
  TenantSecurityContext,
  AutopilotAction,
} from '../src/types/domain';

describe('Autopilot Phase 5: Action Execution & Governance', () => {
  let mockStore = new Map<string, any>();
  const workspaceId = 'test-workspace-123';
  const ownerId = 'owner-456';
  const ctx: TenantSecurityContext = {
    workspaceId,
    ownerId,
    actorUid: ownerId,
    actorName: 'Test Owner',
    actorEmail: 'owner@test.com',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const mockProvider: ServerFirestoreProvider = {
    async readWorkspaceRecords(wid: string): Promise<WorkspaceRecord[]> {
      const results: WorkspaceRecord[] = [];
      for (const [path, data] of mockStore.entries()) {
        if (path.startsWith(`workspaces/${wid}/records/`)) {
          results.push(data);
        }
      }
      return results;
    },
    async readNotification(wid: string, nid: string): Promise<WorkspaceRecord | null> {
      return mockStore.get(`workspaces/${wid}/records/${nid}`) || null;
    },
    async writeBatchNotifications(wid: string, writes: ServerNotificationWrite[]) {
      for (const w of writes) {
        const path = `workspaces/${wid}/records/${w.notificationId}`;
        if (w.type === 'set') {
          mockStore.set(path, w.payload);
        } else {
          const existing = mockStore.get(path) || {};
          mockStore.set(path, { ...existing, ...w.payload });
        }
      }
      return { upsertedCount: writes.length, resolvedCount: 0, skippedPreservedCount: 0 };
    },
    async readActions(wid: string) {
      const results: AutopilotAction[] = [];
      for (const [path, data] of mockStore.entries()) {
        if (path.startsWith(`workspaces/${wid}/autopilot_actions/`)) {
          results.push(data);
        }
      }
      return results;
    },
    async readProposals() {
      return [];
    },
    async readAction(wid: string, aid: string): Promise<AutopilotAction | null> {
      return mockStore.get(`workspaces/${wid}/autopilot_actions/${aid}`) || null;
    },
    async writeBatchActions(wid: string, actions: AutopilotAction[]) {
      for (const a of actions) {
        mockStore.set(`workspaces/${wid}/autopilot_actions/${a.actionId}`, a);
      }
    },
    async updateAction(wid: string, aid: string, updates: Partial<AutopilotAction>) {
      const path = `workspaces/${wid}/autopilot_actions/${aid}`;
      const existing = mockStore.get(path);
      if (!existing) throw new Error('Action not found');
      mockStore.set(path, { ...existing, ...updates });
    },
    async updateRecord(wid: string, rid: string, updates: Partial<WorkspaceRecord>) {
      const path = `workspaces/${wid}/records/${rid}`;
      const existing = mockStore.get(path);
      if (!existing) throw new Error('Record not found');
      mockStore.set(path, { ...existing, ...updates });
    },
    async writeSubcollectionRecord(wid: string, subcoll: string, rid: string, data: any) {
      const path = `workspaces/${wid}/${subcoll}/${rid}`;
      const existing = mockStore.get(path) || {};
      mockStore.set(path, { ...existing, ...data });
    }
  };

  beforeEach(() => {
    mockStore.clear();
    setServerFirestoreProvider(mockProvider);
  });

  afterEach(() => {
    setServerFirestoreProvider(null);
  });

  it('should create a pending action from a proposal for reversible internal tasks', async () => {
    const action = await AutopilotActionService.createActionFromProposal(ctx, 'prop-1', {
      type: 'reversible_internal',
      targetModule: 'invoice',
      targetRecordId: 'inv-1',
      actionKey: 'update_record_status',
      payload: { status: 'Paid' },
      evidence: 'Payment confirmed via bank sync',
      verificationCriteria: {
        module: 'invoice',
        recordId: 'inv-1',
        field: 'status',
        expectedValue: 'Paid',
      },
    });

    assert.equal(action.status, 'Pending');
    assert.equal(action.type, 'reversible_internal');
    assert.equal(action.auditTrail.length, 1);
    assert.equal(action.auditTrail[0].status, 'Pending');
  });

  it('should require approval for sensitive external actions', async () => {
    const action = await AutopilotActionService.createActionFromProposal(ctx, 'prop-2', {
      type: 'sensitive_external',
      targetModule: 'expense',
      targetRecordId: 'exp-1',
      actionKey: 'issue_refund',
      payload: { amount: 500 },
      evidence: 'Duplicate payment detected',
      verificationCriteria: {
        module: 'expense',
        recordId: 'exp-1',
        field: 'status',
        expectedValue: 'Refunded',
      },
    });

    assert.equal(action.status, 'Needs Approval');
    
    const result = await AutopilotActionService.executeAction(ctx, action);
    assert.equal(result.success, false);
    assert.equal(result.status, 'Needs Approval');
  });

  it('should successfully execute and verify a reversible action', async () => {
    const recordPath = `workspaces/${workspaceId}/records/inv-1`;
    mockStore.set(recordPath, {
      recordId: 'inv-1',
      workspaceId,
      module: 'invoice',
      status: 'Open',
    });

    const action = await AutopilotActionService.createActionFromProposal(ctx, 'prop-1', {
      type: 'reversible_internal',
      targetModule: 'invoice',
      targetRecordId: 'inv-1',
      actionKey: 'update_record_status',
      payload: { status: 'Paid' },
      evidence: 'Verified payment',
      verificationCriteria: {
        module: 'invoice',
        recordId: 'inv-1',
        field: 'status',
        expectedValue: 'Paid',
      },
    });

    await mockProvider.writeBatchActions(workspaceId, [action]);

    const result = await AutopilotActionService.executeAction(ctx, action);

    assert.equal(result.success, true);
    assert.equal(result.status, 'Completed');

    const updatedRecord = mockStore.get(recordPath);
    assert.equal(updatedRecord.status, 'Paid');

    const updatedAction = mockStore.get(`workspaces/${workspaceId}/autopilot_actions/${action.actionId}`);
    assert.equal(updatedAction.status, 'Completed');
    assert.ok(updatedAction.auditTrail.length > 2);
  });

  it('should fail execution if verification criteria is not met after side effect', async () => {
    const recordPath = `workspaces/${workspaceId}/records/inv-2`;
    mockStore.set(recordPath, {
      recordId: 'inv-2',
      workspaceId,
      module: 'invoice',
      status: 'Open',
    });

    const originalUpdateRecord = mockProvider.updateRecord;
    mockProvider.updateRecord = async () => {}; 

    const action = await AutopilotActionService.createActionFromProposal(ctx, 'prop-1', {
      type: 'reversible_internal',
      targetModule: 'invoice',
      targetRecordId: 'inv-2',
      actionKey: 'update_record_status',
      payload: { status: 'Paid' },
      evidence: 'Attempted fix',
      verificationCriteria: {
        module: 'invoice',
        recordId: 'inv-2',
        field: 'status',
        expectedValue: 'Paid',
      },
    });

    await mockProvider.writeBatchActions(workspaceId, [action]);

    const result = await AutopilotActionService.executeAction(ctx, action);

    assert.equal(result.success, false);
    assert.equal(result.status, 'Failed');
    assert.match(result.message, /Verification failed/);

    mockProvider.updateRecord = originalUpdateRecord;
  });

  it('should prevent cross-tenant record access during verification', async () => {
    mockStore.set(`workspaces/other-workspace/records/inv-1`, {
      recordId: 'inv-1',
      workspaceId: 'other-workspace',
      module: 'invoice',
      status: 'Open',
    });

    const action = await AutopilotActionService.createActionFromProposal(ctx, 'prop-1', {
      type: 'reversible_internal',
      targetModule: 'invoice',
      targetRecordId: 'inv-1',
      actionKey: 'update_record_status',
      payload: { status: 'Paid' },
      evidence: 'Cross-tenant probe',
      verificationCriteria: {
        module: 'invoice',
        recordId: 'inv-1',
        field: 'status',
        expectedValue: 'Paid',
      },
    });

    await mockProvider.writeBatchActions(workspaceId, [action]);

    const result = await AutopilotActionService.executeAction(ctx, action);

    assert.equal(result.success, false);
    assert.match(result.message, /not found/);
  });
});
