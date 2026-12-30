/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, doc, serverTimestamp, setDoc, updateDoc } from '../lib/firebase.ts';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors.ts';
import { generateSafeId, sanitizeString, withTenantWriteGuard } from '../security/primitives.ts';
import type { AuditLog, TenantSecurityContext, WorkspaceRecord } from '../types/domain.ts';
import { writeAuditLog } from './workspaceService.ts';

export interface CreateLeadInput {
  title: string;
  partyName: string;
  partyEmail?: string;
  phone?: string;
  amount: number;
  source?: string;
  stage?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  nextFollowUpDateIso?: string;
  notes?: string;
}

export interface UpdateLeadDetailsInput {
  title?: string;
  partyName?: string;
  partyEmail?: string;
  phone?: string;
  amount?: number;
  source?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  stage?: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  notes?: string;
}

export interface LeadFollowUpInput {
  leadId: string;
  leadTitle?: string;
  notes: string;
  nextFollowUpDateIso: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
}

export interface CompleteFollowUpInput {
  followUpId: string;
  leadId: string;
  outcomeNotes: string;
  advanceStageTo?: string;
}

export interface CrmTimelineEvent {
  id: string;
  type:
    | 'lead_created'
    | 'lead_updated'
    | 'stage_changed'
    | 'followup_scheduled'
    | 'followup_completed'
    | 'lead_converted'
    | 'system_audit';
  title: string;
  description: string;
  timestampIso: string;
  actorEmail?: string;
  actorRole?: string;
  badge: string;
  badgeColor: 'emerald' | 'sky' | 'amber' | 'purple' | 'slate' | 'rose';
}

function assertValidCrmContext(ctx: TenantSecurityContext, actionName: string): void {
  if (!ctx || !ctx.workspaceId) {
    console.error(`[CRM Service] ${actionName} failed: Null or uninitialized TenantSecurityContext provided.`, { ctx });
    throw new NexvoraAppError('AUTH_REQUIRED', 'Active tenant security context is required for CRM operations.');
  }
  if (!ctx.actorRole) {
    console.error(`[CRM Service] ${actionName} failed: ctx.actorRole is undefined. Context provided:`, ctx);
    throw new NexvoraAppError('RBAC_PERMISSION_DENIED', `Role "undefined" does not hold required permission for ${actionName}. Context missing actorRole.`);
  }
  console.debug(`[CRM Service] Invoking ${actionName} for workspace ${ctx.workspaceId} as ${ctx.actorEmail} (${ctx.actorRole}).`);
}

function formatLeadSubtitle(source?: string, phone?: string, assignedEmployeeName?: string): string {
  const parts: string[] = [];
  if (source && source.trim()) parts.push(`Source: ${sanitizeString(source.trim(), 40)}`);
  if (phone && phone.trim()) parts.push(`Tel: ${sanitizeString(phone.trim(), 25)}`);
  if (assignedEmployeeName && assignedEmployeeName.trim()) parts.push(`Assigned: ${sanitizeString(assignedEmployeeName.trim(), 50)}`);
  return parts.length > 0 ? parts.join(' · ') : 'Direct Lead Pipeline';
}

/**
 * Creates a new CRM Lead and optionally schedules the first follow-up.
 */
export async function createLead(ctx: TenantSecurityContext, input: CreateLeadInput): Promise<string> {
  assertValidCrmContext(ctx, 'createLead');
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const leadId = generateSafeId('lea');
    const code = `LEA-${Date.now().toString().slice(-5)}`;
    const initialStatus = sanitizeString(input.stage || 'New Inquiry', 40);
    const dateToday = new Date().toISOString().slice(0, 10);
    const subtitle = formatLeadSubtitle(input.source, input.phone, input.assignedEmployeeName);

    const recordPayload: WorkspaceRecord = {
      recordId: leadId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'lead' as any,
      code,
      title: sanitizeString(input.title, 160),
      subtitle,
      status: initialStatus,
      category: sanitizeString(input.source || 'Pipeline', 50),
      priority: input.priority || 'medium',
      amount: Math.max(0, input.amount || 0),
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: sanitizeString(input.partyName, 120),
      partyEmail: sanitizeString(input.partyEmail || '', 254),
      referenceCode: input.assignedEmployeeId ? sanitizeString(input.assignedEmployeeId, 80) : '',
      dateIso: input.nextFollowUpDateIso ? sanitizeString(input.nextFollowUpDateIso, 10) : dateToday,
      notes: sanitizeString(input.notes || '', 2000),
      createdAt: serverTimestamp() as any,
      updatedAt: serverTimestamp() as any,
    };

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', leadId), recordPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${leadId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'crm.lead_created',
      targetType: 'lead',
      targetId: leadId,
      summary: `Created lead "${input.title}" (${code}) for ${input.partyName} (Val: ₹${Math.max(0, input.amount || 0).toLocaleString()}).`,
      severity: 'info',
    });

    // If an initial follow-up date was specified, persist the follow-up task record
    if (input.nextFollowUpDateIso && input.nextFollowUpDateIso.trim()) {
      const followUpId = generateSafeId('fup');
      const fupPayload: WorkspaceRecord = {
        recordId: followUpId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'task' as any,
        code: `FUP-${Date.now().toString().slice(-5)}`,
        title: `Follow-up: ${sanitizeString(input.title, 140)}`,
        subtitle: `CRM Follow-up · ${input.partyName}`,
        status: 'Pending',
        category: 'Sales Follow-up',
        priority: input.priority || 'high',
        amount: 0,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: sanitizeString(input.assignedEmployeeName || input.partyName, 120),
        partyEmail: sanitizeString(input.partyEmail || '', 254),
        referenceCode: leadId,
        dateIso: sanitizeString(input.nextFollowUpDateIso, 10),
        notes: sanitizeString(input.notes ? `Initial follow-up: ${input.notes}` : 'Initial sales follow-up scheduled.', 2000),
        createdAt: serverTimestamp() as any,
        updatedAt: serverTimestamp() as any,
      };

      try {
        await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', followUpId), fupPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${followUpId}`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'crm.followup_scheduled',
        targetType: 'lead',
        targetId: leadId,
        summary: `Scheduled initial follow-up for lead "${input.title}" (${code}) on ${input.nextFollowUpDateIso}.`,
        severity: 'info',
      });
    }

    return leadId;
  });
}

/**
 * Updates full editable lead details (contact, value, source, notes, assignee).
 */
export async function updateLeadDetails(
  ctx: TenantSecurityContext,
  leadId: string,
  input: UpdateLeadDetailsInput
): Promise<void> {
  assertValidCrmContext(ctx, 'updateLeadDetails');
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const updatePayload: Record<string, any> = {
      updatedAt: serverTimestamp(),
    };

    if (input.title !== undefined) updatePayload.title = sanitizeString(input.title, 160);
    if (input.partyName !== undefined) updatePayload.partyName = sanitizeString(input.partyName, 120);
    if (input.partyEmail !== undefined) updatePayload.partyEmail = sanitizeString(input.partyEmail, 254);
    if (input.amount !== undefined) updatePayload.amount = Math.max(0, input.amount);
    if (input.priority !== undefined) updatePayload.priority = input.priority;
    if (input.stage !== undefined) updatePayload.status = sanitizeString(input.stage, 40);
    if (input.notes !== undefined) updatePayload.notes = sanitizeString(input.notes, 2000);
    if (input.assignedEmployeeId !== undefined) updatePayload.referenceCode = sanitizeString(input.assignedEmployeeId, 80);

    if (input.source !== undefined || input.phone !== undefined || input.assignedEmployeeName !== undefined) {
      updatePayload.subtitle = formatLeadSubtitle(input.source, input.phone, input.assignedEmployeeName);
      if (input.source) updatePayload.category = sanitizeString(input.source, 50);
    }

    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', leadId), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${ctx.workspaceId}/records/${leadId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'crm.lead_updated',
      targetType: 'lead',
      targetId: leadId,
      summary: `Updated CRM Lead details for "${input.title || leadId}".`,
      severity: 'info',
    });
  });
}

/**
 * Updates lead stage and appends an auditable stage progression event.
 */
export async function updateLeadStage(
  ctx: TenantSecurityContext,
  leadId: string,
  newStage: string,
  notes?: string
): Promise<void> {
  assertValidCrmContext(ctx, 'updateLeadStage');
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const sanitizedStage = sanitizeString(newStage, 40);
    const updatePayload: Record<string, any> = {
      status: sanitizedStage,
      updatedAt: serverTimestamp(),
    };

    if (notes && notes.trim()) {
      updatePayload.notes = sanitizeString(notes, 2000);
    }

    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', leadId), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${ctx.workspaceId}/records/${leadId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'crm.stage_changed',
      targetType: 'lead',
      targetId: leadId,
      summary: `Lead stage changed to "${sanitizedStage}".${notes ? ` Note: ${sanitizeString(notes, 200)}` : ''}`,
      severity: 'info',
    });
  });
}

/**
 * Schedules a follow-up task linked to a CRM lead and updates the lead's next follow-up date.
 */
export async function scheduleLeadFollowUp(
  ctx: TenantSecurityContext,
  input: LeadFollowUpInput
): Promise<string> {
  assertValidCrmContext(ctx, 'scheduleLeadFollowUp');
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const followUpId = generateSafeId('fup');
    const sanitizedDate = sanitizeString(input.nextFollowUpDateIso, 10);

    const recordPayload: WorkspaceRecord = {
      recordId: followUpId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'task' as any,
      code: `FUP-${Date.now().toString().slice(-5)}`,
      title: input.leadTitle ? `Follow-up: ${sanitizeString(input.leadTitle, 140)}` : `Follow-up for Lead ${input.leadId}`,
      subtitle: `CRM Follow-up${input.assignedEmployeeName ? ` · Assigned to ${input.assignedEmployeeName}` : ''}`,
      status: 'Pending',
      category: 'Sales Follow-up',
      priority: input.priority || 'high',
      amount: 0,
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: sanitizeString(input.assignedEmployeeName || '', 120),
      partyEmail: '',
      referenceCode: input.leadId,
      dateIso: sanitizedDate,
      notes: sanitizeString(input.notes, 2000),
      createdAt: serverTimestamp() as any,
      updatedAt: serverTimestamp() as any,
    };

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', followUpId), recordPayload);

      // Update the lead document with the new follow-up date
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', input.leadId), {
        dateIso: sanitizedDate,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${followUpId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'crm.followup_scheduled',
      targetType: 'lead',
      targetId: input.leadId,
      summary: `Scheduled follow-up for ${sanitizedDate}: ${sanitizeString(input.notes, 200)}`,
      severity: 'info',
    });

    return followUpId;
  });
}

/**
 * Marks a scheduled follow-up completed with outcome notes and optionally advances the lead stage.
 */
export async function completeLeadFollowUp(
  ctx: TenantSecurityContext,
  input: CompleteFollowUpInput
): Promise<void> {
  assertValidCrmContext(ctx, 'completeLeadFollowUp');
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const outcomeNotes = sanitizeString(input.outcomeNotes, 2000);

    try {
      // 1. Mark the follow-up task as Completed
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', input.followUpId), {
        status: 'Completed',
        notes: outcomeNotes,
        updatedAt: serverTimestamp(),
      });

      // 2. Optionally advance the lead stage or update notes
      const leadUpdates: Record<string, any> = {
        updatedAt: serverTimestamp(),
      };
      if (input.advanceStageTo && input.advanceStageTo.trim()) {
        leadUpdates.status = sanitizeString(input.advanceStageTo, 40);
      }
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', input.leadId), leadUpdates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${ctx.workspaceId}/records/${input.followUpId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'crm.followup_completed',
      targetType: 'lead',
      targetId: input.leadId,
      summary: `Completed follow-up [${input.followUpId}]. Outcome: ${outcomeNotes}${input.advanceStageTo ? ` (Stage advanced to ${input.advanceStageTo})` : ''}`,
      severity: 'info',
    });
  });
}

/**
 * Merges persistent audit logs and task records for a given lead into a chronological activity history.
 */
export function getLeadActivityTimeline(
  lead: WorkspaceRecord,
  records: WorkspaceRecord[],
  auditLogs: AuditLog[]
): CrmTimelineEvent[] {
  const events: CrmTimelineEvent[] = [];

  // 1. Scan audit logs related to this lead
  for (const log of auditLogs) {
    const isTargetMatch =
      log.targetId === lead.recordId ||
      log.targetId === lead.code ||
      (log.summary && log.summary.includes(lead.code));

    if (isTargetMatch) {
      let type: CrmTimelineEvent['type'] = 'system_audit';
      let badge = 'Audit';
      let badgeColor: CrmTimelineEvent['badgeColor'] = 'slate';

      if (log.action === 'crm.lead_created') {
        type = 'lead_created';
        badge = 'Created';
        badgeColor = 'emerald';
      } else if (log.action === 'crm.lead_updated') {
        type = 'lead_updated';
        badge = 'Updated';
        badgeColor = 'sky';
      } else if (log.action === 'crm.stage_changed') {
        type = 'stage_changed';
        badge = 'Stage';
        badgeColor = 'purple';
      } else if (log.action === 'crm.followup_scheduled') {
        type = 'followup_scheduled';
        badge = 'Follow-up';
        badgeColor = 'amber';
      } else if (log.action === 'crm.followup_completed') {
        type = 'followup_completed';
        badge = 'Completed';
        badgeColor = 'emerald';
      } else if (log.action === 'crm.lead_converted') {
        type = 'lead_converted';
        badge = 'Converted';
        badgeColor = 'emerald';
      }

      const timestampIso =
        typeof log.createdAt === 'string'
          ? log.createdAt
          : (log.createdAt as any)?.toDate?.()?.toISOString() || new Date().toISOString();

      events.push({
        id: log.logId || `log-${Math.random()}`,
        type,
        title: log.summary,
        description: log.actorName ? `By ${log.actorName} (${log.actorRole})` : 'System Event',
        timestampIso,
        actorEmail: log.actorId,
        actorRole: log.actorRole,
        badge,
        badgeColor,
      });
    }
  }

  // 2. Scan follow-up tasks linked to this lead
  const followUpTasks = records.filter(
    (r) => r.module === 'task' && r.referenceCode === lead.recordId
  );

  for (const fup of followUpTasks) {
    const timestampIso =
      typeof fup.createdAt === 'string'
        ? fup.createdAt
        : (fup.createdAt as any)?.toDate?.()?.toISOString() || fup.dateIso || new Date().toISOString();

    const isCompleted = fup.status === 'Completed' || fup.status === 'Done';

    events.push({
      id: `task-${fup.recordId}`,
      type: isCompleted ? 'followup_completed' : 'followup_scheduled',
      title: `${isCompleted ? 'Completed Follow-up' : 'Scheduled Follow-up'}: ${fup.title}`,
      description: fup.notes || `Due date: ${fup.dateIso}`,
      timestampIso,
      actorEmail: fup.partyName || undefined,
      badge: isCompleted ? 'Done' : 'Pending',
      badgeColor: isCompleted ? 'emerald' : 'amber',
    });
  }

  // Deduplicate and sort descending by timestamp
  const uniqueEvents = Array.from(new Map(events.map((e) => [e.id, e])).values());
  return uniqueEvents.sort(
    (a, b) => new Date(b.timestampIso).getTime() - new Date(a.timestampIso).getTime()
  );
}
