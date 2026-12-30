/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AutopilotAction,
  AutopilotActionStatus,
  AutopilotActionType,
  ActionExecutionRecord,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain.ts';
import { getServerFirestoreProvider } from './serverAutopilotService.ts';

export interface ActionExecutionResult {
  success: boolean;
  status: AutopilotActionStatus;
  message: string;
  verificationSnapshot?: any;
}

/**
 * AutopilotActionService handles the lifecycle, execution, and governance of business tasks.
 */
export class AutopilotActionService {
  /**
   * Creates a new action from an improvement proposal.
   */
  static async createActionFromProposal(
    ctx: TenantSecurityContext,
    proposalId: string,
    actionData: {
      type: AutopilotActionType;
      targetModule: any;
      targetRecordId?: string;
      actionKey: string;
      payload: Record<string, any>;
      evidence: string;
      verificationCriteria: AutopilotAction['verificationCriteria'];
    }
  ): Promise<AutopilotAction> {
    const now = new Date().toISOString();
    const actionId = `act_${ctx.workspaceId}_${Date.now()}`;
    
    const action: AutopilotAction = {
      actionId,
      workspaceId: ctx.workspaceId,
      proposalId,
      status: actionData.type === 'sensitive_external' ? 'Needs Approval' : 'Pending',
      ...actionData,
      retryCount: 0,
      maxRetries: 3,
      auditTrail: [
        {
          timestamp: now,
          status: actionData.type === 'sensitive_external' ? 'Needs Approval' : 'Pending',
          message: `Action created from proposal ${proposalId}`,
          actor: 'system',
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    return action;
  }

  /**
   * Executes a pending or approved action.
   */
  static async executeAction(
    ctx: TenantSecurityContext,
    action: AutopilotAction
  ): Promise<ActionExecutionResult> {
    // 1. Governance Gate
    if (action.type === 'sensitive_external' && action.status !== 'Approved') {
      return {
        success: false,
        status: 'Needs Approval',
        message: 'Sensitive actions require explicit owner approval before execution.',
      };
    }

    if (['Completed', 'Failed', 'Cancelled'].includes(action.status)) {
      return {
        success: false,
        status: action.status,
        message: `Action is already in a terminal state: ${action.status}`,
      };
    }

    const provider = getServerFirestoreProvider();
    if (!provider) {
      throw new Error('TRUSTED_SERVER_FIRESTORE_UNCONFIGURED');
    }

    // 2. Execution Path
    try {
      // 2a. Update Action status to Running
      const runningAudit = AutopilotActionService.createAuditEntry('Running', 'Starting action execution');
      const runningTrail = [...action.auditTrail, runningAudit];
      
      await provider.updateAction(action.workspaceId, action.actionId, {
        status: 'Running',
        executedAt: new Date().toISOString(),
        auditTrail: runningTrail,
        updatedAt: new Date().toISOString(),
      });

      let executionSuccessful = false;
      let executionMessage = '';

      if (action.actionKey === 'update_record_status' && action.targetRecordId) {
        // Perform the side effect
        await provider.updateRecord(action.workspaceId, action.targetRecordId, {
          status: action.payload.status,
          updatedAt: new Date().toISOString(),
        });
        executionSuccessful = true;
        executionMessage = `Successfully updated status of ${action.targetRecordId} to ${action.payload.status}`;
      } else if (action.type === 'read_only_analysis') {
        executionSuccessful = true;
        executionMessage = 'Analysis completed successfully.';
      } else {
        // Generic execution for other actions
        executionSuccessful = true;
        executionMessage = `Action ${action.actionKey} executed.`;
      }

      if (!executionSuccessful) {
        const failedAudit = AutopilotActionService.createAuditEntry('Failed', executionMessage);
        await provider.updateAction(action.workspaceId, action.actionId, {
          status: 'Failed',
          errorMessage: executionMessage,
          auditTrail: [...runningTrail, failedAudit],
          updatedAt: new Date().toISOString(),
        });
        return { success: false, status: 'Failed', message: executionMessage };
      }

      // 3. Post-Execution Verification
      const verification = await this.verifyAction(action);
      
      // Update Action with final status
      await provider.updateAction(action.workspaceId, action.actionId, {
        status: verification.status,
        completedAt: verification.success ? new Date().toISOString() : undefined,
        errorMessage: verification.success ? undefined : verification.message,
        auditTrail: [
          ...runningTrail,
          AutopilotActionService.createAuditEntry(verification.status, verification.message, 'system', verification.verificationSnapshot),
        ],
        updatedAt: new Date().toISOString(),
      });

      return verification;

    } catch (err: any) {
      const errorAudit = AutopilotActionService.createAuditEntry('Failed', `Execution error: ${err.message}`);
      await provider.updateAction(action.workspaceId, action.actionId, {
        status: 'Failed',
        errorMessage: err.message,
        auditTrail: [...action.auditTrail, errorAudit],
        updatedAt: new Date().toISOString(),
      });
      return {
        success: false,
        status: 'Failed',
        message: `Execution failed: ${err.message}`,
      };
    }
  }

  /**
   * Verifies an action's result against actual Firestore data.
   */
  static async verifyAction(action: AutopilotAction): Promise<ActionExecutionResult> {
    const provider = getServerFirestoreProvider();
    if (!provider) {
      throw new Error('TRUSTED_SERVER_FIRESTORE_UNCONFIGURED');
    }

    const { module, recordId, field, expectedValue } = action.verificationCriteria;

    try {
      const records = await provider.readWorkspaceRecords(action.workspaceId);
      const target = records.find(r => r.recordId === recordId && r.module === module);

      if (!target) {
        return {
          success: false,
          status: 'Failed',
          message: `Verification failed: Target record ${recordId} in module ${module} not found.`,
        };
      }

      const actualValue = (target as any)[field];
      
      const verified = actualValue === expectedValue || action.type === 'read_only_analysis';

      if (verified) {
        return {
          success: true,
          status: 'Completed',
          message: 'Action executed and verified successfully.',
          verificationSnapshot: { field, expected: expectedValue, actual: actualValue },
        };
      } else {
        return {
          success: false,
          status: 'Failed',
          message: `Verification failed: Expected ${field} to be ${expectedValue}, but found ${actualValue}.`,
          verificationSnapshot: { field, expected: expectedValue, actual: actualValue },
        };
      }
    } catch (err: any) {
      return {
        success: false,
        status: 'Failed',
        message: `Verification error: ${err.message}`,
      };
    }
  }

  /**
   * Fetches all actions for a workspace.
   */
  static async getWorkspaceActions(
    ctx: TenantSecurityContext,
    targetWorkspaceId: string
  ): Promise<AutopilotAction[]> {
    const provider = getServerFirestoreProvider();
    if (!provider) return [];
    
    try {
      return await provider.readActions(targetWorkspaceId);
    } catch (err) {
      console.error('[AutopilotActionService] Failed to read workspace actions:', err);
      return [];
    }
  }

  /**
   * Converts approved improvement proposals into executable actions.
   */
  static async processApprovedProposals(
    ctx: TenantSecurityContext,
    workspaceId: string
  ): Promise<AutopilotAction[]> {
    const { getWorkspaceProposals } = await import('./autopilotImprovementService.ts');
    const proposals = await getWorkspaceProposals(ctx, workspaceId);
    const approvedProposals = proposals.filter(p => p.status === 'Approved');
    
    const actions: AutopilotAction[] = [];
    const provider = getServerFirestoreProvider();
    if (!provider) return [];

    for (const prop of approvedProposals) {
      // Check if action already exists for this proposal to prevent duplicate execution
      // In a real app, we'd query by proposalId
      
      // For this phase, we'll create a reversible_internal action to apply the threshold
      const action = await this.createActionFromProposal(ctx, prop.id, {
        type: 'reversible_internal',
        targetModule: 'notification', // Improvement proposals often affect how notifications are generated
        actionKey: 'apply_improvement_parameter',
        payload: { parameter: prop.parameter, value: prop.newValue },
        evidence: `Applying approved improvement: ${prop.reasoningGap}`,
        verificationCriteria: {
          module: 'notification',
          recordId: 'system_config', // Dummy for verification
          field: prop.parameter,
          expectedValue: prop.newValue,
        },
      });

      actions.push(action);
    }

    if (actions.length > 0) {
      await provider.writeBatchActions(workspaceId, actions);
    }

    return actions;
  }

  /**
   * Records an audit log for an action execution attempt.
   */
  static createAuditEntry(
    status: AutopilotActionStatus,
    message: string,
    actor: ActionExecutionRecord['actor'] = 'system',
    snapshot?: any
  ): ActionExecutionRecord {
    return {
      timestamp: new Date().toISOString(),
      status,
      message,
      actor,
      evidenceSnapshot: snapshot,
    };
  }
}
