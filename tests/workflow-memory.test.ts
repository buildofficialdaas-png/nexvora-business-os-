/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  prepareWorkflowExecution,
  finalizeWorkflowExecution,
} from '../src/services/workflowMemoryIntegration';
import {
  setProjectMemoryTestMode,
  saveProjectMemory,
  getProjectTaskLedger,
  detectChangesAndReverifyTask,
} from '../src/services/projectMemoryService';
import { TenantSecurityContext } from '../src/types/domain';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runWorkflowMemoryTests() {
  console.log('=== Starting Workflow Memory Integration Tests (Phase 9) ===\n');

  setProjectMemoryTestMode(true);

  const wsId = 'ws_workflow_test_01';
  const ownerId = 'usr_owner_workflow';

  const ctx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId,
    actorUid: ownerId,
    actorName: 'Workflow Admin',
    actorEmail: 'admin@workflow.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  // 1. Seed some permanent memory rules and verified facts
  await saveProjectMemory(ctx, {
    category: 'rule',
    title: 'Strict Tax Rounding Rule',
    content: 'All GST calculations must use half-up decimal rounding.',
    source: 'Financial Regulation Compliance',
    status: 'active',
  });

  // 2. Prepare workflow execution (should retrieve memory and verify no prior task exists)
  const prep1 = await prepareWorkflowExecution(ctx, 'Run Revenue Forecast Workflow');
  assert(prep1.shouldExecute === true, 'Workflow should execute when no task ledger exists');
  assert(prep1.memoryContext.length >= 1, 'Workflow successfully retrieved relevant project memories');
  assert(prep1.memoryContext[0].title === 'Strict Tax Rounding Rule', 'Retrieved memory matches seeded rule');

  // 3. Finalize workflow execution (persist to project ledger & memory)
  const taskId = await finalizeWorkflowExecution(ctx, {
    title: 'Run Revenue Forecast Workflow',
    description: 'Calculated monthly revenue projection using historical invoices.',
    status: 'verified_complete',
    claimType: 'verified_fact',
    evidence: 'Deterministic calculation over 3 historical months passed.',
    changedFiles: ['src/services/businessForecastingService.ts'],
    fileHashes: {
      'src/services/businessForecastingService.ts': 'hash_forecasting_v1',
    },
    testResults: {
      passed: true,
      summary: 'All forecasting unit tests passed.',
    },
    recordMemoryRule: {
      title: 'Forecast Average Baseline',
      content: 'Baseline monthly revenue average is 20000 INR based on Q3 data.',
      source: 'Forecasting Workflow Q3',
    },
  });
  assert(Boolean(taskId), 'Successfully finalized workflow execution and recorded task ledger');

  // 4. Test Reliable Task Lifecycle & Duplicate Prevention:
  // Preparing workflow with same taskId should indicate shouldExecute = false (avoid redundant work)
  const prep2 = await prepareWorkflowExecution(ctx, 'Run Revenue Forecast Workflow', taskId);
  assert(prep2.shouldExecute === false, 'Reliable task lifecycle prevents duplicate execution for completed task');
  assert(Boolean(prep2.skipReason?.includes('already completed')), 'Skip reason is clear');

  // 5. Test Change Detection & Stale Evidence:
  // If file changes, task becomes stale and requires re-verification
  const check = await detectChangesAndReverifyTask(ctx, taskId, {
    'src/services/businessForecastingService.ts': 'hash_forecasting_v2_modified',
  });
  assert(check.isStale === true, 'Change detection identifies modified file hash');
  assert(check.status === 'stale_evidence', 'Task transitions to stale_evidence state');

  const staleTask = await getProjectTaskLedger(ctx, taskId);
  assert(staleTask?.status === 'stale_evidence', 'Ledger record correctly updated to stale_evidence');

  // 6. Test preparing workflow after evidence became stale (shouldExecute should now be true)
  const prep3 = await prepareWorkflowExecution(ctx, 'Run Revenue Forecast Workflow', taskId);
  assert(prep3.shouldExecute === true, 'Workflow requires re-execution when evidence is stale');

  console.log('\n[ALL PASS] Workflow Memory Integration Tests (Phase 9) passed successfully.');
}

runWorkflowMemoryTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Workflow Memory Integration Tests failed:', err);
    process.exit(1);
  });
