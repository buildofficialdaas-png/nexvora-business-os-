/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, doc, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch } from '../lib/firebase.ts';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors.ts';
import { roundToTwoDecimals } from '../lib/indiaBusiness.ts';
import { generateSafeId, sanitizeString, withTenantWriteGuard } from '../security/primitives.ts';
import type {
  PayrollAuditEntry,
  PayrollSlipStructuredPayload,
  PayrollStatus,
  TaskExecutionDetails,
  TaskReviewStatus,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain.ts';
import { assertLiveActorMembership, writeAuditLog } from './workspaceService.ts';

export interface CalculatePayrollOptions {
  workingDaysInPeriod?: number;
  statutoryDeductions?: number;
  otherDeductions?: number;
  allowancesOverride?: number;
  forceFixedSalary?: boolean;
}

/**
 * Builds standard WorkspaceRecord payload for payroll_slip module.
 */
function buildPayrollRecordPayload(
  ctx: TenantSecurityContext,
  recordId: string,
  slip: PayrollSlipStructuredPayload
): WorkspaceRecord {
  const today = new Date().toISOString().slice(0, 10);
  return {
    recordId,
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    module: 'payroll_slip',
    code: `PAY-${slip.employeeCode.slice(-4)}-${slip.payPeriod.replace(/-/g, '')}`,
    title: `Payroll: ${slip.employeeTitle} (${slip.payPeriod})`,
    subtitle: `${slip.department} · Net: ₹${slip.netPayableSalary.toLocaleString()} [${slip.status}]`,
    status: slip.status,
    category: slip.department || 'General Staff',
    priority: slip.status === 'Approved' ? 'high' : 'medium',
    amount: slip.netPayableSalary,
    taxAmount: slip.statutoryDeductions + slip.otherDeductions,
    quantity: slip.daysPresent,
    minThreshold: slip.workingDaysInPeriod,
    balance: slip.amountOutstanding,
    partyName: slip.employeeTitle,
    partyEmail: slip.employeeCode,
    referenceCode: slip.employeeRecordId,
    dateIso: slip.paymentDateIso || today,
    notes: JSON.stringify(slip),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function parsePayrollSlipPayload(record: WorkspaceRecord): PayrollSlipStructuredPayload | null {
  if (record.module !== 'payroll_slip' || !record.notes) return null;
  try {
    return JSON.parse(record.notes) as PayrollSlipStructuredPayload;
  } catch {
    return null;
  }
}

/**
 * Workflow: Calculate employee payroll slip for a pay period.
 * Attendance-linked where configured, with overtime & deductions, and wage-protection guarantees.
 */
export async function calculateEmployeePayrollSlip(
  ctx: TenantSecurityContext,
  employee: WorkspaceRecord,
  payPeriod: string, // YYYY-MM
  options: CalculatePayrollOptions = {},
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(
    ctx,
    employee.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      await assertLiveActorMembership(ctx, employee.workspaceId || ctx.workspaceId);

      if (employee.module !== 'employee') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Payroll must be calculated for a valid Employee record.');
      }

      if (!/^\d{4}-\d{2}$/.test(payPeriod)) {
        throw new NexvoraAppError('VALIDATION_ERROR', `Invalid pay period "${payPeriod}". Expected format YYYY-MM.`);
      }

      const cleanEmpId = sanitizeString(employee.recordId, 80);
      const slipId = `pay_${cleanEmpId}_${payPeriod.replace(/-/g, '')}`;

      // Check if payroll slip already exists and is locked
      const existingSlip = existingRecords.find((r) => r.recordId === slipId && r.module === 'payroll_slip');
      if (existingSlip) {
        if (existingSlip.status === 'Paid') {
          throw new NexvoraAppError('VALIDATION_ERROR', `Payroll for ${employee.title} (${payPeriod}) is already Paid & Settled.`);
        }
        if (existingSlip.status === 'Approved') {
          throw new NexvoraAppError(
            'VALIDATION_ERROR',
            `Payroll for ${employee.title} (${payPeriod}) is already Approved. Reject/Cancel approval before recalculating.`
          );
        }
      }

      // Gather attendance for this employee in the specified pay period
      const employeeAttendance = existingRecords.filter(
        (r) =>
          r.module === 'attendance' &&
          r.referenceCode === employee.recordId &&
          r.dateIso &&
          r.dateIso.startsWith(payPeriod)
      );

      let daysPresent = 0;
      let overtimeHours = 0;

      for (const att of employeeAttendance) {
        const s = (att.status || '').toLowerCase();
        if (s === 'present' || s === 'check in') {
          daysPresent += 1;
        } else if (s === 'half day') {
          daysPresent += 0.5;
        } else if (s === 'late') {
          daysPresent += 1;
        }
        overtimeHours += Number(att.taxAmount) || 0;
      }

      const workingDays = options.workingDaysInPeriod || 26;
      const isAttendanceLinked = options.forceFixedSalary ? false : employeeAttendance.length > 0;
      const baseSalary = roundToTwoDecimals(Math.max(0, Number(employee.amount) || 0));
      const allowances = roundToTwoDecimals(
        options.allowancesOverride !== undefined ? options.allowancesOverride : Math.max(0, Number(employee.taxAmount) || 0)
      );

      // Prorated salary calculation
      let proratedBaseSalary = baseSalary;
      if (isAttendanceLinked) {
        const effectiveDays = Math.min(workingDays, daysPresent);
        proratedBaseSalary = roundToTwoDecimals((baseSalary / workingDays) * effectiveDays);
      }

      // Overtime calculation: (baseSalary / (workingDays * 8 hours)) * 1.5 standard multiplier
      const hourlyRate = workingDays > 0 ? baseSalary / (workingDays * 8) : 0;
      const overtimePay = roundToTwoDecimals(hourlyRate * 1.5 * Math.max(0, overtimeHours));

      const statutoryDeductions = roundToTwoDecimals(Math.max(0, options.statutoryDeductions || 0));
      const otherDeductions = roundToTwoDecimals(Math.max(0, options.otherDeductions || 0));

      const grossEarnedSalary = roundToTwoDecimals(proratedBaseSalary + allowances + overtimePay);
      const netPayableSalary = roundToTwoDecimals(
        Math.max(0, grossEarnedSalary - statutoryDeductions - otherDeductions)
      );

      const timestampIso = new Date().toISOString();
      const auditTrail: PayrollAuditEntry[] = [
        {
          action: 'calculated',
          actorName: ctx.actorName,
          actorEmail: ctx.actorEmail,
          timestampIso,
          notes: `Calculated payroll slip for ${payPeriod}: Gross ₹${grossEarnedSalary}, Net ₹${netPayableSalary} (${daysPresent}d present, ${overtimeHours}h OT).`,
        },
      ];

      const payload: PayrollSlipStructuredPayload = {
        employeeRecordId: employee.recordId,
        employeeCode: employee.code,
        employeeTitle: employee.title,
        department: employee.category || 'Staff',
        payPeriod,
        workingDaysInPeriod: workingDays,
        daysPresent,
        overtimeHours,
        baseSalary,
        proratedBaseSalary,
        allowances,
        overtimePay,
        statutoryDeductions,
        otherDeductions,
        grossEarnedSalary,
        netPayableSalary,
        amountPaid: 0,
        amountOutstanding: 0, // 0 until Approved
        status: 'Calculated',
        isAttendanceLinked,
        salaryProtectedNotice:
          'Statutory wage protection active: earned salary cannot be reduced by profitability metrics or automated AI recommendations.',
        auditTrail,
      };

      const recordPayload = buildPayrollRecordPayload(ctx, slipId, payload);
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', slipId), recordPayload);

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'hr.payroll_calculated',
        targetType: 'payroll_slip',
        targetId: slipId,
        summary: `Calculated draft payroll for ${employee.title} (${payPeriod}): Net ₹${netPayableSalary.toFixed(2)}.`,
        severity: 'info',
      });

      return slipId;
    }
  );
}

/**
 * Workflow: Approve draft payroll slip.
 * Transitions slip to Approved and records company liability (amountOutstanding = netPayable).
 */
export async function approvePayrollSlip(
  ctx: TenantSecurityContext,
  slipRecord: WorkspaceRecord,
  notes?: string
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    slipRecord.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      await assertLiveActorMembership(ctx, slipRecord.workspaceId || ctx.workspaceId);

      if (ctx.actorRole === 'staff' || ctx.actorRole === 'viewer') {
        throw new NexvoraAppError('FOUNDER_AUTHORITY_REQUIRED', 'Only Managers, Admins, or Owners can approve payroll.');
      }

      if (slipRecord.module !== 'payroll_slip') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Payroll Slip records can be approved.');
      }

      const parsed = parsePayrollSlipPayload(slipRecord);
      if (!parsed) {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Payroll slip payload is corrupted or missing.');
      }

      if (parsed.status === 'Approved') {
        throw new NexvoraAppError('VALIDATION_ERROR', `Payroll slip ${slipRecord.code} is already Approved.`);
      }

      if (parsed.status === 'Paid') {
        throw new NexvoraAppError('VALIDATION_ERROR', `Payroll slip ${slipRecord.code} is already Paid.`);
      }

      const timestampIso = new Date().toISOString();
      parsed.status = 'Approved';
      parsed.approvedBy = ctx.actorName;
      parsed.approvedAtIso = timestampIso;
      parsed.amountOutstanding = parsed.netPayableSalary;
      parsed.auditTrail.push({
        action: 'approved',
        actorName: ctx.actorName,
        actorEmail: ctx.actorEmail,
        timestampIso,
        notes: notes || 'Payroll slip approved by authorized manager.',
      });

      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', slipRecord.recordId), {
        status: 'Approved',
        balance: parsed.netPayableSalary,
        priority: 'high',
        notes: JSON.stringify(parsed),
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'hr.payroll_approved',
        targetType: 'payroll_slip',
        targetId: slipRecord.recordId,
        summary: `Approved payroll ${slipRecord.code} for ${parsed.employeeTitle}: ₹${parsed.netPayableSalary.toFixed(2)} due.`,
        severity: 'info',
      });
    }
  );
}

/**
 * Workflow: Disburse payroll payment.
 * Transitions slip to Paid, clears outstanding balance, and posts balanced double-entry salary expense journal.
 */
export async function disbursePayrollPayment(
  ctx: TenantSecurityContext,
  slipRecord: WorkspaceRecord,
  paymentMethod: string = 'Bank NEFT Treasury',
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(
    ctx,
    slipRecord.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      await assertLiveActorMembership(ctx, slipRecord.workspaceId || ctx.workspaceId);

      if (ctx.actorRole !== 'owner' && ctx.actorRole !== 'admin') {
        throw new NexvoraAppError('FOUNDER_AUTHORITY_REQUIRED', 'Only Business Owners or Admins can disburse payroll.');
      }

      if (slipRecord.module !== 'payroll_slip') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Payroll Slip records can be disbursed.');
      }

      const parsed = parsePayrollSlipPayload(slipRecord);
      if (!parsed) {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Payroll slip payload is corrupted or missing.');
      }

      if (parsed.status !== 'Approved') {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Cannot disburse payment for unapproved payroll slip ${slipRecord.code} (Current status: ${parsed.status}).`
        );
      }

      if (parsed.amountPaid > 0) {
        throw new NexvoraAppError('VALIDATION_ERROR', `Payroll slip ${slipRecord.code} has already been paid.`);
      }

      const today = new Date().toISOString().slice(0, 10);
      const timestampIso = new Date().toISOString();
      const jrnId = generateSafeId('jrn');
      const jrnCode = `JRN-PAY-${Date.now().toString().slice(-5)}`;
      const netAmount = parsed.netPayableSalary;

      parsed.status = 'Paid';
      parsed.amountPaid = netAmount;
      parsed.amountOutstanding = 0;
      parsed.paymentDateIso = today;
      parsed.paymentMethod = paymentMethod;
      parsed.linkedJournalCode = jrnCode;
      parsed.auditTrail.push({
        action: 'paid',
        actorName: ctx.actorName,
        actorEmail: ctx.actorEmail,
        timestampIso,
        notes: `Disbursed ₹${netAmount.toFixed(2)} via ${paymentMethod} (Journal ${jrnCode}).`,
      });

      const batch = writeBatch(db);

      // 1. Update Payroll Slip
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', slipRecord.recordId), {
        status: 'Paid',
        balance: 0,
        notes: JSON.stringify(parsed),
        updatedAt: serverTimestamp(),
      });

      // 2. Post Balanced Double-Entry Payroll Journal (Dr 5100 Payroll Expenses / Cr 1020 Operating Bank)
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        {
          recordId: jrnId,
          workspaceId: ctx.workspaceId,
          ownerId: ctx.ownerId,
          module: 'journal_entry',
          code: jrnCode,
          title: `Payroll Settlement — ${parsed.employeeTitle} (${parsed.payPeriod})`,
          subtitle: `Dr 5100 Salaries & Wages / Cr 1020 Operating Bank (${paymentMethod})`,
          status: 'Posted',
          category: '5100 · 1020',
          priority: 'matched',
          amount: netAmount,
          taxAmount: netAmount,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: parsed.employeeTitle,
          partyEmail: parsed.employeeCode,
          referenceCode: slipRecord.code,
          dateIso: today,
          notes: `Dr 5100 Payroll Expense: ${netAmount.toFixed(2)} | Cr 1020 Bank Treasury: ${netAmount.toFixed(2)}. Disbursed via ${paymentMethod}.`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        } as unknown as WorkspaceRecord
      );

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'hr.payroll_disbursed',
        targetType: 'payroll_slip',
        targetId: slipRecord.recordId,
        summary: `Disbursed ₹${netAmount.toFixed(2)} payroll for ${parsed.employeeTitle} via ${paymentMethod} (${jrnCode}).`,
        severity: 'info',
      });

      return jrnCode;
    }
  );
}

/**
 * Workflow: Review and approve or request changes on a Kanban Task execution.
 */
export async function reviewTaskExecution(
  ctx: TenantSecurityContext,
  taskRecord: WorkspaceRecord,
  reviewStatus: TaskReviewStatus,
  reviewNotes?: string
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    taskRecord.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      await assertLiveActorMembership(ctx, taskRecord.workspaceId || ctx.workspaceId);

      if (ctx.actorRole === 'viewer') {
        throw new NexvoraAppError('FOUNDER_AUTHORITY_REQUIRED', 'Viewers cannot review task execution.');
      }

      if (taskRecord.module !== 'task') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Task records can be reviewed.');
      }

      let parsedDetails: TaskExecutionDetails | null = null;
      if (taskRecord.notes && taskRecord.notes.trim().startsWith('{')) {
        try {
          parsedDetails = JSON.parse(taskRecord.notes) as TaskExecutionDetails;
        } catch {
          // ignore parsing error
        }
      }

      const timestampIso = new Date().toISOString();
      const updatedDetails: TaskExecutionDetails = {
        assigneeName: parsedDetails?.assigneeName || taskRecord.partyName || 'Unassigned',
        assigneeEmail: parsedDetails?.assigneeEmail || taskRecord.partyEmail || '',
        assignedBy: parsedDetails?.assignedBy || ctx.actorName,
        dueDateIso: parsedDetails?.dueDateIso || taskRecord.dateIso || '',
        completionEvidence: parsedDetails?.completionEvidence,
        completedAtIso: parsedDetails?.completedAtIso,
        reviewStatus,
        reviewedBy: ctx.actorName,
        reviewedAtIso: timestampIso,
        reviewNotes: reviewNotes || `Manager review status updated to ${reviewStatus}.`,
      };

      const newStatus = reviewStatus === 'Approved' ? 'Done' : 'In Progress';

      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', taskRecord.recordId), {
        status: newStatus,
        notes: JSON.stringify(updatedDetails),
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'task.reviewed',
        targetType: 'task',
        targetId: taskRecord.recordId,
        summary: `Reviewed task ${taskRecord.code} (${reviewStatus}): ${reviewNotes || 'No notes'}.`,
        severity: 'info',
      });
    }
  );
}
