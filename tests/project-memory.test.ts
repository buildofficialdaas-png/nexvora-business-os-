/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  saveProjectMemory,
  queryProjectMemories,
  saveProjectTaskLedger,
  getProjectTaskLedger,
  queryProjectTaskLedgers,
  detectChangesAndReverifyTask,
  setProjectMemoryTestMode,
} from '../src/services/projectMemoryService';
import { TenantSecurityContext } from '../src/types/domain';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runProjectMemoryTests() {
  console.log('=== Starting Project Memory & Ledger Tests (Phase 8) ===\n');

  setProjectMemoryTestMode(true);

  const ws1 = 'ws_memory_test_01';
  const ws2 = 'ws_memory_test_02';
  const owner1 = 'usr_owner_01';
  const owner2 = 'usr_owner_02';

  const ctx1: TenantSecurityContext = {
    workspaceId: ws1,
    ownerId: owner1,
    actorUid: owner1,
    actorName: 'Founder 1',
    actorEmail: 'founder1@company.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const ctx2: TenantSecurityContext = {
    workspaceId: ws2,
    ownerId: owner2,
    actorUid: owner2,
    actorName: 'Founder 2',
    actorEmail: 'founder2@company.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  // ==========================================
  // Test 1: Permanent Project Memory Persistence & Versioning
  // ==========================================
  console.log('\n--- Test 1: Memory Persistence & Versioning ---');
  const memId = await saveProjectMemory(ctx1, {
    category: 'rule',
    title: 'Zero-Trust RBAC Governance',
    content: 'Only authenticated Workspace Founder/Owner may manage roles.',
    source: 'Phase 8 Security Spec',
  });
  assert(Boolean(memId), 'Successfully saved project memory record');

  // Update same memory to test versioning increment
  const memIdV2 = await saveProjectMemory(ctx1, {
    memoryId: memId,
    category: 'rule',
    title: 'Zero-Trust RBAC Governance Updated',
    content: 'Only authenticated Workspace Founder/Owner may manage roles. Audit logs immutable.',
    source: 'Phase 8 Security Spec v2',
  });
  assert(memIdV2 === memId, 'Memory ID remains consistent across version updates');

  const memories = await queryProjectMemories(ctx1, { category: 'rule' });
  assert(memories.length >= 1, 'Queried project memories successfully');
  const foundMem = memories.find((m) => m.memoryId === memId);
  assert(Boolean(foundMem), 'Found saved memory in query results');
  assert(foundMem?.version === 2, 'Memory version incremented to 2 correctly');
  assert(foundMem?.source === 'Phase 8 Security Spec v2', 'Memory content updated correctly');

  // ==========================================
  // Test 2: Project Task Ledger Tracking & Evidence
  // ==========================================
  console.log('\n--- Test 2: Project Ledger Tracking & Evidence ---');
  const taskId = await saveProjectTaskLedger(ctx1, {
    title: 'Phase 8 Memory Implementation',
    description: 'Implement structured records for project memory and task ledgers.',
    status: 'verified_complete',
    claimType: 'verified_fact',
    evidence: 'Passed all unit tests and security rules checks.',
    changedFiles: ['src/services/projectMemoryService.ts', 'tests/project-memory.test.ts'],
    fileHashes: {
      'src/services/projectMemoryService.ts': 'hash_abc123',
    },
    testResults: {
      passed: true,
      summary: 'All checks passed without error.',
    },
    unresolvedIssues: [],
  });
  assert(Boolean(taskId), 'Successfully saved project task ledger record');

  const task = await getProjectTaskLedger(ctx1, taskId);
  assert(Boolean(task), 'Retrieved project task ledger record successfully');
  assert(task?.status === 'verified_complete', 'Task status is verified_complete');
  assert(task?.claimType === 'verified_fact', 'Claim type correctly distinguished as verified_fact');
  assert(Boolean(task?.evidence.includes('Passed all unit tests')), 'Evidence correctly recorded');

  // ==========================================
  // Test 3: Change Detection & Stale Evidence
  // ==========================================
  console.log('\n--- Test 3: Change Detection & Stale Evidence ---');
  // Simulate file hash change
  const checkResult = await detectChangesAndReverifyTask(ctx1, taskId, {
    'src/services/projectMemoryService.ts': 'hash_xyz999 (modified)',
  });
  assert(checkResult.isStale === true, 'Change detection correctly flagged stale evidence');
  assert(checkResult.status === 'stale_evidence', 'Task status transitioned to stale_evidence');

  const updatedTask = await getProjectTaskLedger(ctx1, taskId);
  assert(updatedTask?.status === 'stale_evidence', 'Task ledger reflects stale_evidence status');

  // ==========================================
  // Test 4: Workspace Isolation (Cross-Tenant Security)
  // ==========================================
  console.log('\n--- Test 4: Cross-Workspace Isolation ---');
  const ws2Memories = await queryProjectMemories(ctx2, { category: 'rule' });
  assert(ws2Memories.length === 0, 'Workspace 2 cannot access Workspace 1 project memories');

  const ws2Tasks = await queryProjectTaskLedgers(ctx2);
  assert(ws2Tasks.length === 0, 'Workspace 2 cannot access Workspace 1 task ledgers');

  const crossTenantGet = await getProjectTaskLedger(ctx2, taskId);
  assert(crossTenantGet === null, 'Cross-tenant task ledger retrieval returns null');

  // ==========================================
  // Test 5: Non-Lossy Summarization & User Correction Preservation (Facts X, Y, Z Scenario)
  // ==========================================
  console.log('\n--- Test 5: Non-Lossy Summarization & Fact Correction ---');
  // Record Facts X, Y, and Z
  const factXId = await saveProjectMemory(ctx1, {
    category: 'verified_fact',
    title: 'Fact X: Expansion Region',
    content: 'Target expansion set to South East Region.',
    source: 'Strategy Doc v1',
  });
  const factYId = await saveProjectMemory(ctx1, {
    category: 'verified_fact',
    title: 'Fact Y: Budget Allocation',
    content: 'Budget allocated is $50,000.',
    source: 'Finance Sheet v1',
  });
  const factZId = await saveProjectMemory(ctx1, {
    category: 'verified_fact',
    title: 'Fact Z: Regional Lead',
    content: 'Primary contact lead is John Doe.',
    source: 'HR Registry v1',
  });

  assert(Boolean(factXId) && Boolean(factYId) && Boolean(factZId), 'Recorded authoritative facts X, Y, and Z');

  // Explicit user correction on Fact Y
  await saveProjectMemory(ctx1, {
    memoryId: factYId,
    category: 'verified_fact',
    title: 'Fact Y: Budget Allocation (Updated)',
    content: 'Budget allocated updated to $75,000 per board decision.',
    source: 'User Correction v2',
  });

  // Query all active memories for workspace 1
  const allFacts = await queryProjectMemories(ctx1, { category: 'verified_fact', status: 'active' });
  const xFact = allFacts.find((f) => f.memoryId === factXId);
  const yFact = allFacts.find((f) => f.memoryId === factYId);
  const zFact = allFacts.find((f) => f.memoryId === factZId);

  assert(Boolean(xFact), 'Fact X preserved authoritatively');
  assert(Boolean(yFact && yFact.content.includes('$75,000')), 'Fact Y updated correctly without losing record ID');
  assert(Boolean(zFact), 'Fact Z preserved authoritatively');
  assert(yFact?.version === 2, 'Fact Y version incremented accurately');

  console.log('\n[ALL PASS] Project Memory & Ledger Tests (Phase 8) passed successfully.');
}

runProjectMemoryTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Project Memory & Ledger Tests failed:', err);
    process.exit(1);
  });
