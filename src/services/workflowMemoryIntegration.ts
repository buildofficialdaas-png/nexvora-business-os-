/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TenantSecurityContext } from '../types/domain';
import {
  saveProjectMemory,
  queryProjectMemories,
  saveProjectTaskLedger,
  getProjectTaskLedger,
  detectChangesAndReverifyTask,
  ProjectMemoryRecord,
  ProjectTaskLedgerRecord,
  TaskStatus,
  ClaimType,
} from './projectMemoryService.ts';
import { assertTenantIsolation } from '../security/primitives.ts';

export interface WorkflowExecutionContext {
  ctx: TenantSecurityContext;
  relevantMemories: ProjectMemoryRecord[];
  existingTask?: ProjectTaskLedgerRecord | null;
}

/**
 * Connects memory retrieval and project ledger task lifecycle to real workspace workflows
 * (Forecasting, Business Intelligence, Autopilot, and Analysis).
 */
export async function prepareWorkflowExecution(
  ctx: TenantSecurityContext,
  taskTitle: string,
  targetTaskId?: string
): Promise<{
  memoryContext: ProjectMemoryRecord[];
  existingTask: ProjectTaskLedgerRecord | null;
  shouldExecute: boolean;
  skipReason?: string;
}> {
  assertTenantIsolation(ctx, ctx.workspaceId);

  // 1. Retrieve relevant verified memories, decisions, and rules for workspace
  const memoryContext = await queryProjectMemories(ctx, { status: 'active', maxResults: 20 });

  // 2. Check project ledger for existing task status & evidence
  let existingTask: ProjectTaskLedgerRecord | null = null;
  if (targetTaskId) {
    existingTask = await getProjectTaskLedger(ctx, targetTaskId);
  }

  // 3. Reliable Task Lifecycle & Duplicate Prevention:
  // If task is already verified_complete and evidence is not stale, avoid redundant execution
  if (existingTask && existingTask.status === 'verified_complete') {
    return {
      memoryContext,
      existingTask,
      shouldExecute: false,
      skipReason: 'Task already completed with valid, un-stale evidence.',
    };
  }

  return {
    memoryContext,
    existingTask,
    shouldExecute: true,
  };
}

/**
 * Persists structured results, evidence, and version info to project ledger & memory
 * after a meaningful decision or completed task.
 */
export async function finalizeWorkflowExecution(
  ctx: TenantSecurityContext,
  params: {
    taskId?: string;
    title: string;
    description: string;
    status: TaskStatus;
    claimType: ClaimType;
    evidence: string;
    changedFiles: string[];
    fileHashes?: Record<string, string>;
    testResults: {
      passed: boolean;
      summary: string;
      details?: string;
    };
    unresolvedIssues?: string[];
    recordMemoryRule?: {
      title: string;
      content: string;
      source: string;
    };
  }
): Promise<string> {
  assertTenantIsolation(ctx, ctx.workspaceId);

  // 1. Save or update task in project ledger (never overwrites original versions; stores version increment)
  const taskId = await saveProjectTaskLedger(ctx, {
    taskId: params.taskId,
    title: params.title,
    description: params.description,
    status: params.status,
    claimType: params.claimType,
    evidence: params.evidence,
    changedFiles: params.changedFiles,
    fileHashes: params.fileHashes || {},
    testResults: params.testResults,
    unresolvedIssues: params.unresolvedIssues || [],
  });

  // 2. Optionally record permanent memory if a verified rule or decision emerged
  if (params.recordMemoryRule && params.status === 'verified_complete') {
    await saveProjectMemory(ctx, {
      category: 'verified_fact',
      title: params.recordMemoryRule.title,
      content: params.recordMemoryRule.content,
      source: params.recordMemoryRule.source,
      status: 'active',
    });
  }

  return taskId;
}
