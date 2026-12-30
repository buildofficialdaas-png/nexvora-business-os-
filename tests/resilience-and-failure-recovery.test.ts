/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { executeOrchestratedWorkflow } from '../src/services/workflowOrchestrator.ts';
import {
  setProjectMemoryTestMode,
  saveProjectMemory,
  queryProjectMemories,
  getProjectTaskLedger,
  saveProjectTaskLedger,
  detectChangesAndReverifyTask,
} from '../src/services/projectMemoryService.ts';
import { TenantSecurityContext } from '../src/types/domain';
import { assertTenantIsolation, assertWritableWorkspace } from '../src/security/primitives.ts';
import { handleFirestoreError, OperationType, NexvoraAppError } from '../src/lib/errors.ts';
import { parseAiCreationIntent } from '../src/services/aiActionService.ts';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runResilienceTests() {
  console.log('=== Starting Resilience, Failure Recovery & Edge Case Tests ===\n');

  setProjectMemoryTestMode(true);

  const wsA = 'ws_resilience_01';
  const wsB = 'ws_resilience_02';
  const ownerA = 'usr_owner_resilience_A';
  const ownerB = 'usr_owner_resilience_B';

  const validCtxA: TenantSecurityContext = {
    workspaceId: wsA,
    ownerId: ownerA,
    actorUid: ownerA,
    actorName: 'Resilience Owner A',
    actorEmail: 'ownerA@resilience.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const validCtxB: TenantSecurityContext = {
    workspaceId: wsB,
    ownerId: ownerB,
    actorUid: ownerB,
    actorName: 'Resilience Owner B',
    actorEmail: 'ownerB@resilience.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const readOnlyCtxA: TenantSecurityContext = {
    ...validCtxA,
    actorRole: 'viewer',
    isReadOnly: true,
  };

  // ==========================================
  // Test 1: Cross-Workspace Access Isolation
  // ==========================================
  console.log('\n--- Test 1: Cross-Workspace Access Isolation ---');
  let crossAccessCaught = false;
  try {
    assertTenantIsolation(validCtxA, wsB);
  } catch (err: any) {
    crossAccessCaught = true;
    assert(err.message.includes('Cross-tenant access rejected') || err.code === 'TENANT_ISOLATION_VIOLATION', 'Caught cross-workspace access attempt');
  }
  assert(crossAccessCaught, 'Cross-workspace tenant isolation enforced');

  // Save data in Workspace A
  await saveProjectMemory(validCtxA, {
    category: 'rule',
    title: 'Secret Rule A',
    content: 'Private workspace A memory content',
    source: 'Workspace A Spec',
  });

  // Query Workspace B and verify zero data contamination
  const memsB = await queryProjectMemories(validCtxB);
  assert(memsB.length === 0, 'Workspace B cannot see Workspace A memory records');

  // ==========================================
  // Test 2: Read-Only / Expired Tenant Mutation Rejection
  // ==========================================
  console.log('\n--- Test 2: Read-Only / Expired Tenant Mutation Rejection ---');
  let readOnlyCaught = false;
  try {
    assertWritableWorkspace(readOnlyCtxA);
  } catch (err: any) {
    readOnlyCaught = true;
    assert(err.message.toLowerCase().includes('read-only') || err.code === 'SUBSCRIPTION_READ_ONLY_LOCK', 'Caught read-only workspace write attempt');
  }
  assert(readOnlyCaught, 'Read-only viewer cannot execute mutating operations');

  // ==========================================
  // Test 3: Firestore Error Handler Formatter
  // ==========================================
  console.log('\n--- Test 3: Firestore Error Handling & Formatting ---');
  let formattedErrorCaught = false;
  try {
    handleFirestoreError(new Error('Missing or insufficient permissions.'), OperationType.WRITE, 'workspaces/ws_resilience_01');
  } catch (err: any) {
    formattedErrorCaught = true;
    const parsed = JSON.parse(err.message);
    assert(parsed.operationType === 'write', 'Operation type correctly serialized');
    assert(parsed.path === 'workspaces/ws_resilience_01', 'Error path captured');
  }
  assert(formattedErrorCaught, 'Firestore permission error formatted into structured error payload');

  // ==========================================
  // Test 4: Concurrent Non-Idempotent Task Prevention
  // ==========================================
  console.log('\n--- Test 4: Concurrent Non-Idempotent Task Prevention ---');
  const taskIdConcurrent = 'tsk_concurrent_01';

  // Mark task as currently running in project ledger
  await saveProjectTaskLedger(validCtxA, {
    taskId: taskIdConcurrent,
    title: 'Non-Idempotent Payout Execution',
    description: 'Disburse supplier payment',
    status: 'in_progress',
    claimType: 'verified_fact',
    evidence: 'In progress',
    changedFiles: [],
    testResults: { passed: false, summary: 'Running...' },
  });

  let concurrentCaught = false;
  try {
    await executeOrchestratedWorkflow(validCtxA, {
      taskId: taskIdConcurrent,
      title: 'Non-Idempotent Payout Execution',
      description: 'Disburse supplier payment',
      nonIdempotent: true,
      workflowFn: async () => {
        return { success: true, summary: 'Disbursed' };
      },
    });
  } catch (err: any) {
    concurrentCaught = true;
    assert(err.code === 'CONCURRENT_EXECUTION_BLOCKED', 'Concurrent execution blocked code received');
  }
  assert(concurrentCaught, 'Non-idempotent task blocked concurrent re-execution');

  // ==========================================
  // Test 5: Max Retries Capping & Interrupted Task Recovery
  // ==========================================
  console.log('\n--- Test 5: Max Retries Capping & Failure Recovery ---');
  const taskIdMaxRetry = 'tsk_max_retry_01';

  // Record failed task with retry count = 3
  await saveProjectTaskLedger(validCtxA, {
    taskId: taskIdMaxRetry,
    title: 'Repeatedly Failing Inventory Sync',
    description: 'Sync with warehouse API',
    status: 'failed',
    claimType: 'verified_fact',
    evidence: 'Failed 3 times',
    changedFiles: [],
    testResults: { passed: false, summary: 'Connection refused' },
  });

  // Manually increment retry count to simulate 3 retries
  const ledgerRecord = await getProjectTaskLedger(validCtxA, taskIdMaxRetry);
  if (ledgerRecord) {
    ledgerRecord.retryCount = 3;
    ledgerRecord.lastFailureMessage = 'Warehouse API unreachable';
  }

  const retryResult = await executeOrchestratedWorkflow(validCtxA, {
    taskId: taskIdMaxRetry,
    title: 'Repeatedly Failing Inventory Sync',
    description: 'Sync with warehouse API',
    maxRetries: 3,
    workflowFn: async () => {
      return { success: true, summary: 'Recovered' };
    },
  });

  assert(retryResult.success === false, 'Workflow blocked re-execution when max retries exceeded');
  assert(retryResult.summary.includes('Maximum retries'), 'Honest summary returned indicating manual review required');

  // ==========================================
  // Test 6: Partial Workflow Execution & Unresolved Issues
  // ==========================================
  console.log('\n--- Test 6: Partial Workflow Execution & Unresolved Issues ---');
  const taskIdPartial = 'tsk_partial_01';

  const partialRes = await executeOrchestratedWorkflow(validCtxA, {
    taskId: taskIdPartial,
    title: 'Multi-Step Payroll Settlement',
    description: 'Settle employee salaries',
    workflowFn: async () => {
      return {
        success: true,
        summary: 'Settled 8 out of 10 employees.',
        unresolvedIssues: ['Employee EMP-009 missing bank account details', 'Employee EMP-010 tax ID pending'],
      };
    },
  });

  assert(partialRes.success === true, 'Workflow returned success boolean');
  assert(partialRes.status === 'unresolved', 'Workflow marked as unresolved due to pending issues');

  const partialLedger = await getProjectTaskLedger(validCtxA, taskIdPartial);
  assert(partialLedger?.status === 'unresolved', 'Task ledger accurately records unresolved status');
  assert(partialLedger?.unresolvedIssues.length === 2, 'Unresolved issues preserved in ledger record');

  // ==========================================
  // Test 7: Stale Evidence & Hash Re-Verification
  // ==========================================
  console.log('\n--- Test 7: Stale Evidence Re-Verification ---');
  const taskIdStale = 'tsk_stale_01';

  await saveProjectTaskLedger(validCtxA, {
    taskId: taskIdStale,
    title: 'Tax Compliance Calculation',
    description: 'Compute GSTR-3B tax summary',
    status: 'verified_complete',
    claimType: 'verified_fact',
    evidence: 'Calculated using rules v1',
    changedFiles: ['src/services/taxService.ts'],
    fileHashes: { 'src/services/taxService.ts': 'hash_v1_old' },
    testResults: { passed: true, summary: 'Tax verified' },
  });

  const checkStale = await detectChangesAndReverifyTask(validCtxA, taskIdStale, {
    'src/services/taxService.ts': 'hash_v2_new_code',
  });

  assert(checkStale.isStale === true, 'Change detection identified stale file hash');
  assert(checkStale.status === 'stale_evidence', 'Task status updated to stale_evidence');

  // ==========================================
  // Test 8: Deterministic AI Action Proposal Extraction Fallback
  // ==========================================
  console.log('\n--- Test 8: AI Intent Extraction Integrity ---');
  const promptText = 'Create a invoice for Rahul Traders for 45000 INR';
  const parsedIntent = parseAiCreationIntent(promptText);

  assert(parsedIntent !== null, 'Successfully parsed creation intent');
  if (parsedIntent && parsedIntent.type === 'suggest_create_form') {
    assert(parsedIntent.module === 'invoice', 'Module correctly inferred as invoice');
    assert(parsedIntent.partyName === 'Rahul Traders', 'Counterparty extracted without placeholders');
    assert(parsedIntent.amount === 45000, 'Amount extracted accurately');
  }

  console.log('\n[ALL PASS] All Resilience & Failure Recovery Tests Passed Successfully.');
}

runResilienceTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Resilience tests failed:', err);
    process.exit(1);
  });
