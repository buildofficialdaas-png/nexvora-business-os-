import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runDailyGrowthScanner } from '../src/services/dailyGrowthScanner';
import { 
  enableInMemoryFirestoreTestStore, 
  getInMemoryFirestoreTestStore 
} from '../src/lib/firebase';
import type { 
  TenantSecurityContext, 
  WorkspaceRecord 
} from '../src/types/domain';
import { setProjectMemoryTestMode, queryProjectTaskLedgers } from '../src/services/projectMemoryService';

describe('Daily Growth Scanner Suite', () => {
  const wsId = 'ws_scan_test_01';
  const ownerId = 'usr_scanner_owner';
  
  const ctx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: ownerId,
    actorUid: ownerId,
    actorName: 'Scanner Operator',
    actorEmail: 'scanner@test.com',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
    setProjectMemoryTestMode(true);
  });

  it('1. Detects new insights and creates growth tasks', async () => {
    const records: WorkspaceRecord[] = [
      {
        recordId: 'inv_1',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'invoice',
        code: 'INV-101',
        title: 'Overdue Bill',
        status: 'Overdue',
        amount: 25000,
        taxAmount: 0,
        balance: 25000,
        dateIso: '2023-01-01',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any
    ];

    // Mock AI execution gateway to avoid real API calls in this specific test or rely on fallback
    // Since we are in a test environment, executeCentralizedAiQuery will likely return a fallback string
    
    const result = await runDailyGrowthScanner(ctx, records);
    
    assert.ok(result.tasksCreated > 0, 'Should have created at least one task');
    
    const tasks = await queryProjectTaskLedgers(ctx, { status: 'planned' });
    const growthTask = tasks.find(t => t.title.includes('Growth Action: Stalled Cash Flow'));
    
    assert.ok(growthTask, 'Growth task should exist in ledger');
    assert.strictEqual(growthTask.status, 'planned');
    assert.ok(growthTask.description.length > 0, 'Description should contain AI or Fallback result');
  });

  it('2. Deduplicates against existing planned tasks', async () => {
    const records: WorkspaceRecord[] = [
      {
        recordId: 'inv_1',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'invoice',
        code: 'INV-101',
        title: 'Overdue Bill',
        status: 'Overdue',
        amount: 25000,
        taxAmount: 0,
        balance: 25000,
        dateIso: '2023-01-01',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any
    ];

    // Run first time
    const result1 = await runDailyGrowthScanner(ctx, records);
    assert.strictEqual(result1.tasksCreated, 1);

    // Run second time immediately with same records
    const result2 = await runDailyGrowthScanner(ctx, records);
    assert.strictEqual(result2.tasksCreated, 0, 'Should not create duplicate tasks for same insight');
  });
});
