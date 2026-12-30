/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { executeOrchestratedWorkflow } from '../src/services/workflowOrchestrator';
import { setProjectMemoryTestMode, getProjectTaskLedger } from '../src/services/projectMemoryService';
import { TenantSecurityContext } from '../src/types/domain';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runOrchestratorTests() {
  console.log('=== Starting Workflow Orchestrator Tests (Phase 10) ===\n');

  setProjectMemoryTestMode(true);

  const wsId = 'ws_orchestrator_test_01';
  const ownerId = 'usr_owner_orch';

  const ctx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId,
    actorUid: ownerId,
    actorName: 'Orchestrator Admin',
    actorEmail: 'admin@orch.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  // ==========================================
  // Test 1: Successful Orchestrated Workflow Execution
  // ==========================================
  console.log('\n--- Test 1: Successful Orchestrated Workflow ---');
  const res1 = await executeOrchestratedWorkflow(ctx, {
    taskId: 'tsk_success_01',
    title: 'Revenue Projection Calculation',
    description: 'Calculate Q4 revenue projections deterministically.',
    claimType: 'verified_fact',
    changedFiles: ['src/services/businessForecastingService.ts'],
    fileHashes: { 'src/services/businessForecastingService.ts': 'hash_v1' },
    workflowFn: async () => {
      return {
        success: true,
        summary: 'Calculated revenue projection of 60,000 INR successfully.',
      };
    },
  });

  assert(res1.success === true, 'Orchestrated workflow executed successfully');
  assert(res1.status === 'verified_complete', 'Workflow status is verified_complete');
  assert(res1.skippedDueToDuplicate !== true, 'First execution ran normally');

  // ==========================================
  // Test 2: Duplicate Prevention (Skip Redundant Run)
  // ==========================================
  console.log('\n--- Test 2: Duplicate Prevention ---');
  const res2 = await executeOrchestratedWorkflow(ctx, {
    taskId: 'tsk_success_01',
    title: 'Revenue Projection Calculation',
    description: 'Calculate Q4 revenue projections deterministically.',
    claimType: 'verified_fact',
    changedFiles: ['src/services/businessForecastingService.ts'],
    fileHashes: { 'src/services/businessForecastingService.ts': 'hash_v1' },
    workflowFn: async () => {
      throw new Error('Should not be called due to duplicate prevention');
    },
  });

  assert(res2.success === true, 'Duplicate execution check returned success');
  assert(res2.skippedDueToDuplicate === true, 'Task skipped re-execution because evidence was valid');

  // ==========================================
  // Test 3: Stale Evidence Re-Verification
  // ==========================================
  console.log('\n--- Test 3: Stale Evidence Re-Verification ---');
  let executionCount = 0;
  const res3 = await executeOrchestratedWorkflow(ctx, {
    taskId: 'tsk_success_01',
    title: 'Revenue Projection Calculation',
    description: 'Calculate Q4 revenue projections deterministically.',
    claimType: 'verified_fact',
    changedFiles: ['src/services/businessForecastingService.ts'],
    fileHashes: { 'src/services/businessForecastingService.ts': 'hash_v2_updated' }, // CHANGED HASH
    workflowFn: async () => {
      executionCount++;
      return {
        success: true,
        summary: 'Recalculated revenue projection with updated forecasting logic.',
      };
    },
  });

  assert(res3.success === true, 'Stale evidence workflow re-executed successfully');
  assert(executionCount === 1, 'Workflow re-executed because file hash changed (stale evidence)');
  assert(res3.skippedDueToDuplicate !== true, 'Did not skip execution since evidence was stale');

  // ==========================================
  // Test 4: Honest Failure & Retry Handling
  // ==========================================
  console.log('\n--- Test 4: Honest Failure & Retry Handling ---');
  const res4 = await executeOrchestratedWorkflow(ctx, {
    taskId: 'tsk_fail_02',
    title: 'Faulty Inventory Sync',
    description: 'Attempt inventory synchronization with failing provider.',
    maxRetries: 2,
    workflowFn: async () => {
      return {
        success: false,
        summary: 'Inventory provider timeout.',
        details: 'Connection refused by warehouse API.',
      };
    },
  });

  assert(res4.success === false, 'Workflow failure reported honestly');
  assert(res4.status === 'failed', 'Task ledger reflects failed status');
  assert(Boolean(res4.error), 'Failure error details captured');

  const failedTaskRecord = await getProjectTaskLedger(ctx, 'tsk_fail_02');
  assert(failedTaskRecord?.status === 'failed', 'Task ledger state is failed');

  console.log('\n[ALL PASS] Workflow Orchestrator Tests (Phase 10) passed successfully.');
}

runOrchestratorTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Workflow Orchestrator Tests failed:', err);
    process.exit(1);
  });
