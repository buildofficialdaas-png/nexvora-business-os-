/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLead,
  updateLeadDetails,
  updateLeadStage,
  scheduleLeadFollowUp,
  completeLeadFollowUp,
  getLeadActivityTimeline,
} from '../src/services/crmService';
import { convertLeadToCustomer } from '../src/services/erpService';
import {
  enableInMemoryFirestoreTestStore,
  disableInMemoryFirestoreTestStore,
  getInMemoryFirestoreTestStore,
} from '../src/lib/firebase';
import type {
  AuditLog,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../src/types/domain';

describe('Nexvora CRM Lead Management, Follow-Ups & Persistent Activity Suite', () => {
  const wsId = 'ws_crm_test_01';
  let memoryStore: Map<string, any>;

  const ownerCtx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: 'usr_owner_01',
    actorUid: 'usr_owner_01',
    actorName: 'Aarav Sharma',
    actorEmail: 'aarav@nexvora-enterprise.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const managerCtx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: 'usr_owner_01',
    actorUid: 'usr_mgr_02',
    actorName: 'Priya Patel',
    actorEmail: 'priya@nexvora-enterprise.in',
    actorRole: 'manager',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const viewerCtx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: 'usr_owner_01',
    actorUid: 'usr_viewer_03',
    actorName: 'Rohan Mehta',
    actorEmail: 'rohan@nexvora-enterprise.in',
    actorRole: 'viewer',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  beforeEach(() => {
    memoryStore = enableInMemoryFirestoreTestStore();
  });

  afterEach(() => {
    disableInMemoryFirestoreTestStore();
  });

  it('1. Successfully creates a lead with rich fields and logs crm.lead_created audit entry', async () => {
    const leadId = await createLead(managerCtx, {
      title: '50-Seat Enterprise ERP Rollout',
      partyName: 'Reliance Retail Logistics',
      partyEmail: 'procurement@relianceretail.example',
      phone: '+91 98200 12345',
      amount: 450000,
      source: 'Trade Expo / Conference',
      stage: 'New Inquiry',
      priority: 'high',
      assignedEmployeeId: 'mem_sales_01',
      assignedEmployeeName: 'Vikram Malhotra',
      notes: 'Initial meeting at Mumbai Retail Summit. Needs GST e-invoicing and warehouse multi-location tracking.',
    });

    assert.ok(leadId, 'Lead ID should be returned');

    // Verify stored lead record in Firestore
    const storedLead = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.ok(storedLead, 'Lead record must be persisted in workspace records');
    assert.equal(storedLead.module, 'lead');
    assert.equal(storedLead.title, '50-Seat Enterprise ERP Rollout');
    assert.equal(storedLead.partyName, 'Reliance Retail Logistics');
    assert.equal(storedLead.partyEmail, 'procurement@relianceretail.example');
    assert.equal(storedLead.amount, 450000);
    assert.equal(storedLead.status, 'New Inquiry');
    assert.equal(storedLead.priority, 'high');
    assert.ok(storedLead.subtitle.includes('Source: Trade Expo'));
    assert.ok(storedLead.subtitle.includes('Tel: +91 98200 12345'));
    assert.ok(storedLead.subtitle.includes('Assigned: Vikram Malhotra'));

    // Verify audit log
    const auditEntries = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/auditLogs/`))
      .map(([, v]) => v);

    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0].action, 'crm.lead_created');
    assert.equal(auditEntries[0].targetId, leadId);
    assert.equal(auditEntries[0].actorRole, 'manager');
  });

  it('2. Schedules initial follow-up task on lead creation when nextFollowUpDateIso is provided', async () => {
    const targetDate = '2026-11-05';
    const leadId = await createLead(ownerCtx, {
      title: 'Cloud POS Franchise Expansion',
      partyName: 'Chai Point Outlets',
      partyEmail: 'franchise@chaipoint.example',
      phone: '+91 98450 99887',
      amount: 1200000,
      source: 'Inbound Website',
      stage: 'Qualified',
      priority: 'urgent',
      assignedEmployeeName: 'Priya Patel',
      nextFollowUpDateIso: targetDate,
      notes: 'Demo booked with Regional Ops VP.',
    });

    const storedLead = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.ok(storedLead);
    assert.equal(storedLead.dateIso, targetDate);

    // Verify created follow-up task record
    const records = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/records/`))
      .map(([, v]) => v);

    const followUpTask = records.find(
      (r) => r.module === 'task' && r.referenceCode === leadId
    );
    assert.ok(followUpTask, 'Follow-up task must be persisted');
    assert.equal(followUpTask.status, 'Pending');
    assert.equal(followUpTask.dateIso, targetDate);
    assert.equal(followUpTask.category, 'Sales Follow-up');
    assert.ok(followUpTask.title.includes('Cloud POS Franchise Expansion'));

    // Verify two audit logs: crm.lead_created and crm.followup_scheduled
    const auditEntries = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/auditLogs/`))
      .map(([, v]) => v);

    const leadCreatedLog = auditEntries.find((a) => a.action === 'crm.lead_created');
    const followupLog = auditEntries.find((a) => a.action === 'crm.followup_scheduled');
    assert.ok(leadCreatedLog);
    assert.ok(followupLog);
  });

  it('3. Updates lead details (contact, amount, notes, priority) with crm.lead_updated audit log', async () => {
    const leadId = await createLead(ownerCtx, {
      title: 'Initial Opportunity Title',
      partyName: 'Original Party',
      amount: 100000,
      source: 'Inbound Website',
    });

    await updateLeadDetails(ownerCtx, leadId, {
      title: 'Updated Scope: Multi-Location GST ERP',
      partyName: 'Original Party Pvt Ltd',
      partyEmail: 'cfo@originalparty.com',
      phone: '+91 99999 11111',
      amount: 250000,
      priority: 'urgent',
      notes: 'Revised scope after requirements discussion.',
    });

    const updated = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.equal(updated.title, 'Updated Scope: Multi-Location GST ERP');
    assert.equal(updated.partyName, 'Original Party Pvt Ltd');
    assert.equal(updated.partyEmail, 'cfo@originalparty.com');
    assert.equal(updated.amount, 250000);
    assert.equal(updated.priority, 'urgent');

    const auditEntries = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/auditLogs/`))
      .map(([, v]) => v);

    const updateLog = auditEntries.find((a) => a.action === 'crm.lead_updated');
    assert.ok(updateLog, 'crm.lead_updated audit entry must exist');
  });

  it('4. Updates lead stage through validated workflow and writes crm.stage_changed', async () => {
    const leadId = await createLead(ownerCtx, {
      title: 'Supply Chain SaaS Contract',
      partyName: 'Delhivery HubBLR',
      amount: 300000,
    });

    await updateLeadStage(ownerCtx, leadId, 'Proposal Sent', 'Sent commercial proposal with 18% GST estimate.');

    const updated = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.equal(updated.status, 'Proposal Sent');

    const auditEntries = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/auditLogs/`))
      .map(([, v]) => v);

    const stageLog = auditEntries.find((a) => a.action === 'crm.stage_changed');
    assert.ok(stageLog, 'crm.stage_changed audit entry must exist');
    assert.ok(stageLog.summary.includes('Proposal Sent'));
  });

  it('5. Schedules follow-up, completes follow-up with outcome notes, and advances pipeline stage', async () => {
    const leadId = await createLead(ownerCtx, {
      title: 'Pharma Batch Serialization Deal',
      partyName: 'Sun Pharma Lab Partner',
      amount: 600000,
      stage: 'Qualified',
    });

    // Schedule a follow-up
    const followUpId = await scheduleLeadFollowUp(ownerCtx, {
      leadId,
      leadTitle: 'Pharma Batch Serialization Deal',
      nextFollowUpDateIso: '2026-11-10',
      assignedEmployeeName: 'Vikram Malhotra',
      notes: 'Discuss CDSCO batch validation compliance module.',
    });

    assert.ok(followUpId);
    const fupRecord = memoryStore.get(`workspaces/${wsId}/records/${followUpId}`);
    assert.equal(fupRecord.status, 'Pending');
    assert.equal(fupRecord.referenceCode, leadId);

    // Complete the follow-up
    await completeLeadFollowUp(ownerCtx, {
      followUpId,
      leadId,
      outcomeNotes: 'Client verified serialization module. Approved commercial proposal.',
      advanceStageTo: 'Negotiation',
    });

    // Verify task is completed
    const completedFup = memoryStore.get(`workspaces/${wsId}/records/${followUpId}`);
    assert.equal(completedFup.status, 'Completed');
    assert.ok(completedFup.notes.includes('Client verified serialization'));

    // Verify lead stage advanced
    const updatedLead = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.equal(updatedLead.status, 'Negotiation');

    // Verify audit logs
    const auditEntries = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/auditLogs/`))
      .map(([, v]) => v);

    const completedLog = auditEntries.find((a) => a.action === 'crm.followup_completed');
    assert.ok(completedLog, 'crm.followup_completed audit entry must exist');
  });

  it('6. Constructs persistent chronological activity timeline combining audit logs and follow-up tasks', async () => {
    const leadId = await createLead(ownerCtx, {
      title: 'Automotive Spares Distribution',
      partyName: 'Hero MotoCorp Vendor',
      amount: 800000,
    });

    await updateLeadStage(ownerCtx, leadId, 'Proposal Sent', 'Delivered RFQ.');

    const fupId = await scheduleLeadFollowUp(ownerCtx, {
      leadId,
      nextFollowUpDateIso: '2026-11-12',
      notes: 'Contract review meeting.',
    });

    await completeLeadFollowUp(ownerCtx, {
      followUpId: fupId,
      leadId,
      outcomeNotes: 'Contract review successful.',
      advanceStageTo: 'Negotiation',
    });

    // Gather records and audit logs from store
    const allRecords: WorkspaceRecord[] = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/records/`))
      .map(([, v]) => v);

    const allAuditLogs: AuditLog[] = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/auditLogs/`))
      .map(([, v]) => v);

    const lead = allRecords.find((r) => r.recordId === leadId)!;
    assert.ok(lead);

    const timeline = getLeadActivityTimeline(lead, allRecords, allAuditLogs);
    assert.ok(timeline.length >= 4, `Expected at least 4 timeline events, got ${timeline.length}`);

    // Verify timeline event types
    const types = timeline.map((e) => e.type);
    assert.ok(types.includes('lead_created'));
    assert.ok(types.includes('stage_changed'));
    assert.ok(types.includes('followup_scheduled'));
    assert.ok(types.includes('followup_completed'));
  });

  it('7. Converts won lead to customer idempotently and logs crm.lead_converted', async () => {
    const leadId = await createLead(ownerCtx, {
      title: 'Hospitality Management Suite',
      partyName: 'Lemon Tree Hotels Mumbai',
      partyEmail: 'gm.mumbai@lemontree.example',
      amount: 500000,
      stage: 'Negotiation',
    });

    const liveRecords: WorkspaceRecord[] = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/records/`))
      .map(([, v]) => v);

    const lead = liveRecords.find((r) => r.recordId === leadId)!;

    // Convert lead to customer
    const customerId = await convertLeadToCustomer(ownerCtx, lead, liveRecords);
    assert.ok(customerId);

    // Verify lead status is now Closed Won
    const convertedLead = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.equal(convertedLead.status, 'Closed Won');

    // Verify customer record created
    const customerRecord = memoryStore.get(`workspaces/${wsId}/records/${customerId}`);
    assert.ok(customerRecord);
    assert.equal(customerRecord.module, 'customer');
    assert.equal(customerRecord.status, 'Active');

    // Test duplicate conversion protection (Idempotency)
    const updatedRecords: WorkspaceRecord[] = Array.from(memoryStore.entries())
      .filter(([k]) => k.startsWith(`workspaces/${wsId}/records/`))
      .map(([, v]) => v);

    await assert.rejects(
      async () => {
        await convertLeadToCustomer(ownerCtx, convertedLead, updatedRecords);
      },
      (err: any) => {
        assert.ok(err.message.includes('has already been converted'));
        return true;
      }
    );
  });

  it('8. Rejects operations with RBAC error when actorRole is undefined or has insufficient permission', async () => {
    // Missing actorRole
    const unauthenticatedCtx: any = {
      workspaceId: wsId,
      ownerId: 'usr_01',
      actorRole: undefined,
    };

    await assert.rejects(
      async () => {
        await createLead(unauthenticatedCtx, {
          title: 'Unauthorized Deal',
          partyName: 'Hack Corp',
          amount: 1000,
          source: 'Website',
          notes: '',
        });
      },
      (err: any) => {
        assert.ok(err.message.includes('Role "undefined" does not hold required permission'));
        return true;
      }
    );

    // Viewer role lacking module:write permission
    await assert.rejects(
      async () => {
        await createLead(viewerCtx, {
          title: 'Viewer Attempt Deal',
          partyName: 'Viewer Corp',
          amount: 5000,
          source: 'Website',
          notes: '',
        });
      },
      (err: any) => {
        assert.ok(
          err.message.includes('does not hold required permission "module:write"') ||
          err.code === 'RBAC_PERMISSION_DENIED'
        );
        return true;
      }
    );
  });

  it('9. Rejects cross-workspace write attempts (Workspace Isolation)', async () => {
    const foreignWorkspaceCtx: TenantSecurityContext = {
      ...ownerCtx,
      workspaceId: 'ws_foreign_99',
    };

    const leadId = await createLead(ownerCtx, {
      title: 'Target Workspace Lead',
      partyName: 'Target Org',
      amount: 50000,
    });

    const lead = memoryStore.get(`workspaces/${wsId}/records/${leadId}`);
    assert.ok(lead);

    // Attempt to convert lead belonging to wsId using context from ws_foreign_99
    await assert.rejects(
      async () => {
        await convertLeadToCustomer(foreignWorkspaceCtx, lead, [lead]);
      },
      (err: any) => {
        assert.ok(
          err.message.includes('Cross-tenant access rejected') ||
          err.code === 'TENANT_ISOLATION_VIOLATION'
        );
        return true;
      }
    );
  });
});
