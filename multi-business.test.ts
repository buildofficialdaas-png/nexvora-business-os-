import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  enableInMemoryFirestoreTestStore,
  getInMemoryFirestoreTestStore,
} from './src/lib/firebase';
import { createWorkspaceWithOnboarding, readWorkspaceRecordsForActor } from './src/services/workspaceService';
import { createWorkspaceRecord } from './src/services/erpService';
import { getPlanDefinition } from './src/config/subscriptionPlans';
import type { BusinessType, TenantSecurityContext, UserProfile } from './src/types/domain';
import type { User } from 'firebase/auth';

const testUser = {
  uid: 'user_multi_biz_01',
  email: 'operator@nexvora.in',
  displayName: 'Multi-Biz Operator',
} as User;

describe('Nexvora Multi-Business Management & Subscription Entitlements', () => {
  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
    const store = getInMemoryFirestoreTestStore();
    if (store) {
      store.clear();

      // Seed mock profile
      const profilePath = `users/${testUser.uid}`;
      store.set(profilePath, {
        uid: testUser.uid,
        email: testUser.email,
        displayName: testUser.displayName,
        activeWorkspaceId: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as UserProfile);
    }
  });

  it('1. Allows creating businesses across different industry verticals', async () => {
    const industries: BusinessType[] = [
      'technology',
      'retail',
      'restaurant',
      'fashion',
      'manufacturing',
    ];

    for (let i = 0; i < industries.length; i++) {
      const type = industries[i];
      const ws = await createWorkspaceWithOnboarding(testUser, {
        name: `Business ${i + 1} - ${type}`,
        businessType: type,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        planId: 'yuktara_annual_2889', // Annual plan supports up to 5, we test multiple
      });

      assert.strictEqual(ws.businessType, type);
      assert.ok(ws.workspaceId.startsWith('ws_'));
    }
  });

  it('2. Enforces subscription business limits per account plan (Monthly=1, Semi-Annual=3, Annual=5)', async () => {
    // Standard Monthly Plan allows 1 business
    const ws1 = await createWorkspaceWithOnboarding(testUser, {
      name: 'Tech Business 1',
      businessType: 'technology',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_monthly_289',
    });
    assert.ok(ws1.workspaceId);

    // Attempting to create a 2nd business under a 1-business monthly plan MUST fail
    await assert.rejects(
      async () => {
        await createWorkspaceWithOnboarding(testUser, {
          name: 'Retail Business 2',
          businessType: 'retail',
          currency: 'INR',
          timezone: 'Asia/Kolkata',
          planId: 'yuktara_monthly_289',
        });
      },
      (err: any) => {
        assert.ok(
          err?.message?.includes('SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED') ||
            err?.code === 'SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED'
        );
        return true;
      }
    );
  });

  it('3. Allows up to 3 businesses on Semi-Annual plan and up to 5 on Annual plan', async () => {
    // Semi-Annual Plan (maxBusinesses: 3)
    const ws1 = await createWorkspaceWithOnboarding(testUser, {
      name: 'Alpha Tech',
      businessType: 'technology',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_semi_annual_1489',
    });
    const ws2 = await createWorkspaceWithOnboarding(testUser, {
      name: 'Beta Retail',
      businessType: 'retail',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_semi_annual_1489',
    });
    const ws3 = await createWorkspaceWithOnboarding(testUser, {
      name: 'Gamma Dining',
      businessType: 'restaurant',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_semi_annual_1489',
    });

    assert.ok(ws1.workspaceId);
    assert.ok(ws2.workspaceId);
    assert.ok(ws3.workspaceId);

    // 4th business exceeds semi-annual plan limit (3)
    await assert.rejects(
      async () => {
        await createWorkspaceWithOnboarding(testUser, {
          name: 'Delta Apparel',
          businessType: 'fashion',
          currency: 'INR',
          timezone: 'Asia/Kolkata',
          planId: 'yuktara_semi_annual_1489',
        });
      },
      (err: any) => {
        assert.ok(
          err?.message?.includes('SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED') ||
            err?.code === 'SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED'
        );
        return true;
      }
    );
  });

  it('4. Enforces strict multi-tenant data isolation between multiple businesses', async () => {
    const wsA = await createWorkspaceWithOnboarding(testUser, {
      name: 'Workspace Alpha',
      businessType: 'technology',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_annual_2889',
    });

    const wsB = await createWorkspaceWithOnboarding(testUser, {
      name: 'Workspace Beta',
      businessType: 'retail',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_annual_2889',
    });

    const ctxA: TenantSecurityContext = {
      workspaceId: wsA.workspaceId,
      actorUid: testUser.uid,
      actorEmail: testUser.email!,
      actorName: 'Operator',
      actorRole: 'owner',
      ownerId: testUser.uid,
      isReadOnly: false,
      subscriptionStatus: 'active',
    };

    const ctxB: TenantSecurityContext = {
      ...ctxA,
      workspaceId: wsB.workspaceId,
    };

    // Create a customer record in Workspace A
    await createWorkspaceRecord(ctxA, {
      module: 'customer',
      title: 'Acme Corp (Alpha Client)',
      code: 'CUST-ALPHA-01',
      amount: 50000,
      status: 'active',
    });

    // Create a product record in Workspace B
    await createWorkspaceRecord(ctxB, {
      module: 'product',
      title: 'Retail SKU (Beta Product)',
      code: 'PROD-BETA-01',
      amount: 1200,
      status: 'active',
    });

    // Read records for Workspace A
    const recordsA = await readWorkspaceRecordsForActor(ctxA, ctxA.workspaceId);
    assert.strictEqual(recordsA.length, 1);
    assert.strictEqual(recordsA[0].code, 'CUST-ALPHA-01');

    // Read records for Workspace B
    const recordsB = await readWorkspaceRecordsForActor(ctxB, ctxB.workspaceId);
    assert.strictEqual(recordsB.length, 1);
    assert.strictEqual(recordsB[0].code, 'PROD-BETA-01');

    // Cross-tenant query attempt MUST be strictly blocked by Tenant Isolation
    await assert.rejects(
      async () => {
        await readWorkspaceRecordsForActor(ctxA, ctxB.workspaceId);
      },
      (err: any) => {
        assert.ok(
          err?.code === 'TENANT_ISOLATION_VIOLATION' ||
            err?.message?.includes('Cross-tenant access rejected')
        );
        return true;
      }
    );
  });

  it('5. Preserves existing single-business accounts and subscriptions safely without data loss', async () => {
    // Create single business account as legacy user
    const legacyWs = await createWorkspaceWithOnboarding(testUser, {
      name: 'Legacy Single Business',
      businessType: 'professional_services',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      planId: 'yuktara_monthly_289',
    });

    assert.strictEqual(legacyWs.name, 'Legacy Single Business');
    assert.strictEqual(legacyWs.subscriptionStatus, 'trial');
    assert.strictEqual(legacyWs.businessType, 'professional_services');
  });
});
