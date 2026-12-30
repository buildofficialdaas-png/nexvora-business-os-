/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TenantSecurityContext } from '../types/domain';
import { prepareWorkflowExecution, finalizeWorkflowExecution } from './workflowMemoryIntegration.ts';
import { getProjectTaskLedger, detectChangesAndReverifyTask, TaskStatus, ClaimType } from './projectMemoryService.ts';
import { assertTenantIsolation } from '../security/primitives.ts';
import { NexvoraAppError } from '../lib/errors.ts';

export interface OrchestratedWorkflowOptions {
  taskId: string;
  title: string;
  description: string;
  nonIdempotent?: boolean;
  maxRetries?: number;
  claimType?: ClaimType;
  changedFiles?: string[];
  fileHashes?: Record<string, string>;
  workflowFn: () => Promise<{
    success: boolean;
    summary: string;
    details?: string;
    unresolvedIssues?: string[];
  }>;
}

export interface OrchestratedResult<T = any> {
  success: boolean;
  taskId: string;
  status: TaskStatus;
  summary: string;
  result?: T;
  error?: string;
  skippedDueToDuplicate?: boolean;
}

/**
 * Central Workflow Orchestrator:
 * Coordinates project memory, workflow memory integration, task ledger, Autopilot,
 * business intelligence, and forecasting services with strict lifecycle management,
 * failure recovery, non-idempotent action protection, and honest persistence verification.
 */
export async function executeOrchestratedWorkflow<T = any>(
  ctx: TenantSecurityContext,
  options: OrchestratedWorkflowOptions
): Promise<OrchestratedResult<T>> {
  assertTenantIsolation(ctx, ctx.workspaceId);

  const maxRetries = options.maxRetries ?? 3;
  const taskId = options.taskId;

  // 1. Before operation: Retrieve relevant workspace memories & check task ledger
  const prep = await prepareWorkflowExecution(ctx, options.title, taskId);
  const existingTask = prep.existingTask;

  // 2. Check if evidence is still valid (change detection) or if task is already completed
  if (existingTask && existingTask.status === 'verified_complete' && options.fileHashes) {
    const rev = await detectChangesAndReverifyTask(ctx, taskId, options.fileHashes);
    if (!rev.isStale) {
      return {
        success: true,
        taskId,
        status: 'verified_complete',
        summary: 'Skipped execution: Task already completed with valid, un-stale evidence.',
        skippedDueToDuplicate: true,
      };
    }
  } else if (existingTask && existingTask.status === 'verified_complete' && !options.fileHashes) {
    return {
      success: true,
      taskId,
      status: 'verified_complete',
      summary: 'Skipped execution: Task already completed.',
      skippedDueToDuplicate: true,
    };
  }

  // 3. Non-idempotent protection & bounded retries
  if (existingTask && existingTask.status === 'failed' && existingTask.retryCount >= maxRetries) {
    return {
      success: false,
      taskId,
      status: 'failed',
      summary: `Task execution blocked: Maximum retries (${maxRetries}) exceeded. Requires manual review.`,
      error: existingTask.lastFailureMessage || 'Max retries exceeded',
    };
  }

  if (existingTask && existingTask.status === 'in_progress' && options.nonIdempotent) {
    throw new NexvoraAppError(
      'CONCURRENT_EXECUTION_BLOCKED',
      `Non-idempotent task "${taskId}" is currently running. Refusing duplicate execution.`
    );
  }

  // 4. Record execution state as 'in_progress' / 'running'
  const retryCount = existingTask ? (existingTask.retryCount || 0) : 0;
  await finalizeWorkflowExecution(ctx, {
    taskId,
    title: options.title,
    description: options.description,
    status: 'in_progress',
    claimType: options.claimType || 'verified_fact',
    evidence: 'Task execution started by central workflow orchestrator.',
    changedFiles: options.changedFiles || [],
    fileHashes: options.fileHashes || {},
    testResults: {
      passed: false,
      summary: 'Execution in progress...',
    },
  });

  // 5. Execute workflow with error handling and honest failure recording
  try {
    const execResult = await options.workflowFn();

    if (!execResult.success) {
      // Record failure honestly without claiming persistence succeeded
      await finalizeWorkflowExecution(ctx, {
        taskId,
        title: options.title,
        description: options.description,
        status: 'failed',
        claimType: options.claimType || 'verified_fact',
        evidence: `Execution failed: ${execResult.summary}`,
        changedFiles: options.changedFiles || [],
        fileHashes: options.fileHashes || {},
        testResults: {
          passed: false,
          summary: execResult.summary,
          details: execResult.details,
        },
        unresolvedIssues: execResult.unresolvedIssues || ['Execution failed'],
      });

      return {
        success: false,
        taskId,
        status: 'failed',
        summary: execResult.summary,
        error: execResult.details || execResult.summary,
      };
    }

    // 6. Verification succeeded: Mark completed (verified_complete) and persist evidence
    const finalStatus: TaskStatus = (execResult.unresolvedIssues && execResult.unresolvedIssues.length > 0)
      ? 'unresolved'
      : 'verified_complete';

    await finalizeWorkflowExecution(ctx, {
      taskId,
      title: options.title,
      description: options.description,
      status: finalStatus,
      claimType: options.claimType || 'verified_fact',
      evidence: `Verification passed: ${execResult.summary}`,
      changedFiles: options.changedFiles || [],
      fileHashes: options.fileHashes || {},
      testResults: {
        passed: true,
        summary: execResult.summary,
        details: execResult.details,
      },
      unresolvedIssues: execResult.unresolvedIssues || [],
    });

    return {
      success: true,
      taskId,
      status: finalStatus,
      summary: execResult.summary,
    };
  } catch (err: any) {
    // Record failure honestly
    const errorMessage = err?.message || String(err);
    await finalizeWorkflowExecution(ctx, {
      taskId,
      title: options.title,
      description: options.description,
      status: 'failed',
      claimType: options.claimType || 'verified_fact',
      evidence: `Execution threw unhandled exception: ${errorMessage}`,
      changedFiles: options.changedFiles || [],
      fileHashes: options.fileHashes || {},
      testResults: {
        passed: false,
        summary: 'Unhandled exception during workflow execution',
        details: errorMessage,
      },
      unresolvedIssues: [errorMessage],
    });

    return {
      success: false,
      taskId,
      status: 'failed',
      summary: 'Workflow execution threw an error.',
      error: errorMessage,
    };
  }
}
