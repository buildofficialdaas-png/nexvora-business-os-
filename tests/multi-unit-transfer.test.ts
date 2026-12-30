import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { 
  enableInMemoryFirestoreTestStore, 
  getInMemoryFirestoreTestStore 
} from '../src/lib/firebase';
import { executeInterUnitInventoryTransfer } from '../src/services/multiUnitService';
import type { TenantSecurityContext, Workspace, WorkspaceRecord } from '../src/types/domain';

describe('Nexvora Inter-Unit Inventory Transfer (Snacks vs Restaurant vs Banquet)', () => {
  const ownerId = 'usr_food_owner';
  
  const snacksWs: Workspace = {
    workspaceId: 'ws_snacks_01',
    ownerId,
    name: 'Foodie Snacks Counter',
    slug: 'snacks-counter',
    businessType: 'retail',
    subscriptionStatus: 'active',
  } as any;

  const restaurantWs: Workspace = {
    workspaceId: 'ws_restaurant_02',
    ownerId,
    name: 'Fine Dining Restaurant',
    slug: 'fine-dining',
    businessType: 'restaurant',
    subscriptionStatus: 'active',
  } as any;

  const ownerCtx: TenantSecurityContext = {
    workspaceId: snacksWs.workspaceId,
    ownerId,
    actorUid: ownerId,
    actorName: 'Food Owner',
    actorEmail: 'owner@food.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
    const store = getInMemoryFirestoreTestStore();
    if (store) store.clear();
  });

  it('1. Atomically transfers 50 units of Samosa from Snacks to Restaurant', async () => {
    const productCode = 'SKU-SAMOSA-01';
    
    // Initial State
    const snacksProduct: WorkspaceRecord = {
      recordId: 'prod_snacks_1',
      workspaceId: snacksWs.workspaceId,
      ownerId,
      module: 'product',
      code: productCode,
      title: 'Frozen Samosa Large',
      quantity: 100,
      minThreshold: 10,
      amount: 25,
      taxAmount: 15, // cost
      status: 'Active',
    } as any;

    const allWorkspaces = [snacksWs, restaurantWs];
    const allRecords = [snacksProduct];

    // Seed initial product in mock store
    const store = getInMemoryFirestoreTestStore()!;
    store.set(`workspaces/${snacksWs.workspaceId}/records/${snacksProduct.recordId}`, snacksProduct);

    const result = await executeInterUnitInventoryTransfer(
      ownerCtx,
      snacksWs.workspaceId,
      restaurantWs.workspaceId,
      productCode,
      50,
      15, // cost
      allWorkspaces,
      allRecords,
      'Restocking restaurant for evening shift.'
    );

    assert.ok(result.sourceMovCode.includes('XFER-OUT'));
    assert.ok(result.targetMovCode.includes('XFER-IN'));

    const finalStore = getInMemoryFirestoreTestStore()!;
    
    // Verify Snacks Stock Deduction
    const updatedSnacksProd = finalStore.get(`workspaces/${snacksWs.workspaceId}/records/${snacksProduct.recordId}`)!;
    assert.strictEqual(updatedSnacksProd.quantity, 50, 'Snacks stock should be 50');
    
    // Verify Restaurant Stock Addition
    const restaurantRecords = Array.from(finalStore.values())
      .filter(r => r.workspaceId === restaurantWs.workspaceId && r.module === 'product' && r.code === productCode);
    assert.strictEqual(restaurantRecords.length, 1);
    assert.strictEqual(restaurantRecords[0].quantity, 50, 'Restaurant stock should be 50');
    
    // Verify Dual Inter-Company Journals
    const journals = Array.from(finalStore.values()).filter(r => r.module === 'journal_entry');
    assert.strictEqual(journals.length, 2, 'Should have two clearing journals');
    
    const outJournal = journals.find(j => j.workspaceId === snacksWs.workspaceId)!;
    const inJournal = journals.find(j => j.workspaceId === restaurantWs.workspaceId)!;
    
    assert.ok(outJournal.category.includes('1900'), 'Out journal should use clearing account 1900');
    assert.ok(inJournal.category.includes('1900'), 'In journal should use clearing account 1900');
  });

  it('2. Prevents unauthorized cross-owner transfers', async () => {
    const maliciousCtx: TenantSecurityContext = {
      ...ownerCtx,
      ownerId: 'usr_hacker',
    };

    await assert.rejects(
      async () => {
        await executeInterUnitInventoryTransfer(
          maliciousCtx,
          snacksWs.workspaceId,
          restaurantWs.workspaceId,
          'SKU-ANY',
          10,
          10,
          [snacksWs, restaurantWs],
          []
        );
      },
      (err: any) => {
        assert.ok(err.message.includes('TENANT_ISOLATION_VIOLATION') || err.code === 'TENANT_ISOLATION_VIOLATION');
        return true;
      }
    );
  });
});
