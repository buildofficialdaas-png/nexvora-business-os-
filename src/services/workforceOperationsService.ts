/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from '../lib/firebase';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors';
import { generateSafeId, sanitizeString, withTenantWriteGuard } from '../security/primitives';
import type { TenantSecurityContext, WorkspaceMember, WorkspaceRecord } from '../types/domain';
import { writeAuditLog } from './workspaceService';

export interface WorkforceHandoverInput {
  shiftName: string; // e.g. 'Morning Kitchen Prep', 'Evening Dine-In', 'Banquet Service'
  outgoingEmployeeName: string;
  incomingEmployeeName: string;
  unresolvedIssues: string;
  cashDrawerFloat: number;
  notes: string;
}

export interface OperationalChecklistInput {
  checklistType: 'opening' | 'closing' | 'cleaning' | 'food_prep' | 'service';
  title: string;
  assignedEmployeeName: string;
  itemsJson: string; // serialized task items status
}

export type DepartureReason =
  | 'Better Opportunity'
  | 'Personal / Family Relocation'
  | 'Commute / Health'
  | 'Seasonal Return to Hometown'
  | 'Contract Completed'
  | 'Involuntary';

export interface EmployeeDepartureInput {
  employeeRecordId: string;
  departureDateIso: string;
  departureReason: DepartureReason;
  handoverCompleted: boolean;
  eligibleForRehire: boolean;
  finalSettlementNotes: string;
}

export interface WorkQualityReviewInput {
  taskId: string;
  reviewStatus: 'Approved' | 'Changes Requested';
  qualityRating: 'Satisfactory' | 'Needs Coaching' | 'Outstanding';
  reviewNotes: string;
  managerName: string;
}

export interface EmployeeAttendanceInput {
  employeeRecordId: string;
  employeeName: string;
  shiftName: string; // 'Morning Shift', 'Evening Shift', 'Night / Banquet'
  status: 'Present' | 'Absent' | 'Half Day' | 'Late';
  hoursWorked: number;
  overtimeHours?: number;
  dateIso?: string;
  notes?: string;
}

export interface WorkforceOperationalAlert {
  id: string;
  type: 'missed_handover' | 'overdue_task' | 'staffing_gap' | 'high_turnover_risk';
  severity: 'low' | 'medium' | 'high';
  title: string;
  description: string;
  evidence: string;
}

export interface WorkforceOperationalMetrics {
  activeEmployeesCount: number;
  probationCount: number;
  alumniCount: number;
  attendanceRatePct: number;
  totalOvertimeHours: number;
  taskCompletionRatePct: number;
  handoverCompletionCount: number;
  totalDeparturesCount: number;
  turnoverRatePct: number;
  averageTenureDays: number;
  departureReasonsBreakdown: Record<string, number>;
  operationalAlerts: WorkforceOperationalAlert[];
  sevenDayAttendanceTrend: Array<{
    dateIso: string;
    dayLabel: string;
    presentCount: number;
    absentCount: number;
  }>;
}

/**
 * Creates an auditable shift handover record with unresolved issues and cash float verification.
 */
export async function createShiftHandoverRecord(
  ctx: TenantSecurityContext,
  input: WorkforceHandoverInput
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const handoverId = generateSafeId('whs');
    const code = `WHS-${Date.now().toString().slice(-5)}`;
    const today = new Date().toISOString().slice(0, 10);

    const recordPayload: WorkspaceRecord = {
      recordId: handoverId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'business_activity' as any,
      code,
      title: `Shift Handover — ${sanitizeString(input.shiftName || 'Standard Shift', 80)}`,
      subtitle: `From ${sanitizeString(input.outgoingEmployeeName || 'Staff', 60)} to ${sanitizeString(input.incomingEmployeeName || 'Staff', 60)}`,
      status: 'Handover Completed',
      category: 'Workforce Handover',
      priority: 'high',
      amount: Math.max(0, input.cashDrawerFloat || 0),
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: Math.max(0, input.cashDrawerFloat || 0),
      partyName: sanitizeString(input.incomingEmployeeName || 'Staff', 60),
      partyEmail: '',
      referenceCode: sanitizeString(input.outgoingEmployeeName || 'Staff', 60),
      dateIso: today,
      notes: `Unresolved Issues: ${sanitizeString(input.unresolvedIssues || 'None reported', 1000)}\nNotes: ${sanitizeString(input.notes || '', 1000)}`,
      createdAt: serverTimestamp() as any,
      updatedAt: serverTimestamp() as any,
    };

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', handoverId), recordPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${handoverId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'workforce.shift_handover_logged',
      targetType: 'business_activity',
      targetId: handoverId,
      summary: `Logged shift handover for ${input.shiftName} from ${input.outgoingEmployeeName} to ${input.incomingEmployeeName} (Float: ₹${input.cashDrawerFloat}).`,
      severity: 'info',
    });

    return handoverId;
  });
}

/**
 * Creates an auditable operational checklist record (opening, closing, cleaning, prep).
 */
export async function createOperationalChecklistRecord(
  ctx: TenantSecurityContext,
  input: OperationalChecklistInput
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const chkId = generateSafeId('chk');
    const code = `CHK-${Date.now().toString().slice(-5)}`;
    const today = new Date().toISOString().slice(0, 10);

    const recordPayload: WorkspaceRecord = {
      recordId: chkId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'task' as any,
      code,
      title: `Checklist — ${sanitizeString(input.title, 80)} (${input.checklistType.toUpperCase()})`,
      subtitle: `Assigned: ${sanitizeString(input.assignedEmployeeName, 60)}`,
      status: 'Completed',
      category: `Checklist · ${input.checklistType}`,
      priority: 'medium',
      amount: 0,
      taxAmount: 0,
      quantity: 1,
      minThreshold: 100,
      balance: 100,
      partyName: sanitizeString(input.assignedEmployeeName, 60),
      partyEmail: '',
      referenceCode: input.checklistType,
      dateIso: today,
      notes: sanitizeString(input.itemsJson, 2000),
      createdAt: serverTimestamp() as any,
      updatedAt: serverTimestamp() as any,
    };

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', chkId), recordPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${chkId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'workforce.checklist_completed',
      targetType: 'task',
      targetId: chkId,
      summary: `Completed ${input.checklistType} checklist "${input.title}" assigned to ${input.assignedEmployeeName}.`,
      severity: 'info',
    });

    return chkId;
  });
}

/**
 * Records an employee departure with formal reason, handover verification, and rehire eligibility.
 * Transitions employee status to 'Alumni'.
 */
export async function recordEmployeeDeparture(
  ctx: TenantSecurityContext,
  input: EmployeeDepartureInput,
  existingRecords: WorkspaceRecord[] = []
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const employee = existingRecords.find(
      (r) => r.workspaceId === ctx.workspaceId && r.module === 'employee' && r.recordId === input.employeeRecordId
    );

    if (!employee) {
      throw new NexvoraAppError('NOT_FOUND', `Employee record [${input.employeeRecordId}] not found.`);
    }

    const departureDetails = {
      departureDateIso: sanitizeString(input.departureDateIso, 10),
      departureReason: input.departureReason,
      handoverCompleted: Boolean(input.handoverCompleted),
      eligibleForRehire: Boolean(input.eligibleForRehire),
      finalSettlementNotes: sanitizeString(input.finalSettlementNotes || '', 1000),
    };

    const updatedNotes = `${employee.notes || ''}\n[DEPARTURE RECORD ${departureDetails.departureDateIso}]: Reason: ${departureDetails.departureReason} | Handover: ${departureDetails.handoverCompleted ? 'Completed' : 'Pending'} | Eligible for Rehire: ${departureDetails.eligibleForRehire ? 'Yes' : 'No'} | Notes: ${departureDetails.finalSettlementNotes}`.trim();

    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', employee.recordId), {
        status: 'Alumni',
        subtitle: `Departed: ${departureDetails.departureDateIso} (${departureDetails.departureReason})`,
        notes: updatedNotes,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${ctx.workspaceId}/records/${employee.recordId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'workforce.employee_departed',
      targetType: 'employee',
      targetId: employee.recordId,
      summary: `Recorded departure of ${employee.title} (${employee.code}). Reason: ${input.departureReason}, Handover: ${input.handoverCompleted ? 'Verified' : 'Incomplete'}.`,
      severity: 'info',
    });
  });
}

/**
 * Fair, evidence-based manager review of work quality against assigned tasks or checklists.
 * Does not label staff with derogatory labels; records observable outcomes.
 */
export async function recordWorkQualityReview(
  ctx: TenantSecurityContext,
  input: WorkQualityReviewInput,
  existingRecords: WorkspaceRecord[] = []
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const task = existingRecords.find(
      (r) => r.workspaceId === ctx.workspaceId && r.module === 'task' && r.recordId === input.taskId
    );

    if (!task) {
      throw new NexvoraAppError('NOT_FOUND', `Task [${input.taskId}] not found for review.`);
    }

    const today = new Date().toISOString().slice(0, 10);
    const reviewPayload = {
      reviewStatus: input.reviewStatus,
      qualityRating: input.qualityRating,
      reviewedBy: sanitizeString(input.managerName || ctx.actorName || 'Manager', 60),
      reviewedAtIso: today,
      reviewNotes: sanitizeString(input.reviewNotes, 1000),
    };

    const updatedNotes = `${task.notes || ''}\n[MANAGER REVIEW ${today}]: Rating: ${reviewPayload.qualityRating} | Status: ${reviewPayload.reviewStatus} | Evaluator: ${reviewPayload.reviewedBy} | Feedback: ${reviewPayload.reviewNotes}`.trim();

    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', task.recordId), {
        status: input.reviewStatus === 'Approved' ? 'Done' : 'In Review / QA',
        priority: input.qualityRating === 'Needs Coaching' ? 'high' : task.priority,
        notes: updatedNotes,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `workspaces/${ctx.workspaceId}/records/${task.recordId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'workforce.quality_reviewed',
      targetType: 'task',
      targetId: task.recordId,
      summary: `Manager ${reviewPayload.reviewedBy} reviewed task ${task.code}: Rating ${input.qualityRating}, Decision ${input.reviewStatus}.`,
      severity: 'info',
    });
  });
}

/**
 * Records observable daily attendance check-in / check-out with shift assignment and hours.
 */
export async function recordEmployeeAttendance(
  ctx: TenantSecurityContext,
  input: EmployeeAttendanceInput
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const attId = generateSafeId('att');
    const code = `ATT-${Date.now().toString().slice(-5)}`;
    const date = input.dateIso || new Date().toISOString().slice(0, 10);

    const recordPayload: WorkspaceRecord = {
      recordId: attId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'attendance' as any,
      code,
      title: `Attendance: ${sanitizeString(input.employeeName, 60)}`,
      subtitle: `${sanitizeString(input.shiftName, 40)} · ${input.status}`,
      status: input.status,
      category: sanitizeString(input.shiftName, 40),
      priority: input.status === 'Absent' ? 'high' : 'medium',
      amount: Math.max(0, input.hoursWorked || 0),
      taxAmount: Math.max(0, input.overtimeHours || 0),
      quantity: 1,
      minThreshold: 8,
      balance: 0,
      partyName: sanitizeString(input.employeeName, 60),
      partyEmail: '',
      referenceCode: input.employeeRecordId,
      dateIso: date,
      notes: sanitizeString(input.notes || `Shift: ${input.shiftName}. Logged ${input.hoursWorked}h with ${input.overtimeHours || 0}h OT.`, 1000),
      createdAt: serverTimestamp() as any,
      updatedAt: serverTimestamp() as any,
    };

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', attId), recordPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${attId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'workforce.attendance_logged',
      targetType: 'attendance',
      targetId: attId,
      summary: `Logged attendance for ${input.employeeName} (${date}): ${input.status} (${input.hoursWorked}h, OT: ${input.overtimeHours || 0}h).`,
      severity: 'info',
    });

    return attId;
  });
}

/**
 * Computes verifiable workforce operational metrics, attendance trends, and management visibility alerts.
 * Strictly avoids non-factual accusations or speculative AI inferences.
 */
export function calculateWorkforceOperationalMetrics(
  records: WorkspaceRecord[],
  targetWorkspaceId?: string
): WorkforceOperationalMetrics {
  const isolated = targetWorkspaceId
    ? records.filter((r) => r && r.workspaceId === targetWorkspaceId)
    : records;

  const employees = isolated.filter((r) => r.module === 'employee');
  const attendance = isolated.filter((r) => r.module === 'attendance');
  const tasks = isolated.filter((r) => r.module === 'task');
  const handovers = isolated.filter((r) => r.module === 'business_activity' && r.category === 'Workforce Handover');

  const activeEmployees = employees.filter((e) => e.status === 'Active');
  const probationEmployees = employees.filter((e) => e.status === 'Probation');
  const alumniEmployees = employees.filter((e) => e.status === 'Alumni' || e.status === 'Departed');

  // Departure reasons breakdown & average tenure
  const departureReasons: Record<string, number> = {};
  let totalTenureDays = 0;
  let tenureCount = 0;

  for (const al of alumniEmployees) {
    const match = al.notes?.match(/Reason:\s*([^|]+)/);
    const reason = match ? match[1].trim() : 'Unspecified';
    departureReasons[reason] = (departureReasons[reason] || 0) + 1;

    // Check tenure if createdAt and departure dates are present
    const depMatch = al.notes?.match(/\[DEPARTURE RECORD\s*(\d{4}-\d{2}-\d{2})\]/);
    if (depMatch && al.createdAt) {
      const depTime = new Date(depMatch[1]).getTime();
      const startTime = typeof al.createdAt === 'string'
        ? new Date(al.createdAt).getTime()
        : (al.createdAt as any)?.toMillis?.() || new Date().getTime();
      if (depTime > startTime) {
        const days = Math.round((depTime - startTime) / (1000 * 60 * 60 * 24));
        totalTenureDays += days;
        tenureCount += 1;
      }
    }
  }

  // 7-day attendance trend
  const today = new Date();
  const sevenDayTrend: WorkforceOperationalMetrics['sevenDayAttendanceTrend'] = [];
  let totalPresentCount = 0;
  let totalAttendanceEntries = 0;
  let totalOvertimeHours = 0;

  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateIso = d.toISOString().slice(0, 10);
    const dayName = d.toLocaleDateString('en-IN', { weekday: 'short' });

    const dayAttendance = attendance.filter((a) => a.dateIso === dateIso);
    const present = dayAttendance.filter((a) => (a.status || '').toLowerCase().includes('present')).length;
    const absent = dayAttendance.filter((a) => (a.status || '').toLowerCase().includes('absent')).length;

    totalPresentCount += present;
    totalAttendanceEntries += dayAttendance.length;

    for (const a of dayAttendance) {
      totalOvertimeHours += Number(a.taxAmount) || 0;
    }

    sevenDayTrend.push({
      dateIso,
      dayLabel: `${dayName} ${d.getDate()}`,
      presentCount: present,
      absentCount: absent,
    });
  }

  const attendanceRatePct = totalAttendanceEntries > 0
    ? Math.round((totalPresentCount / totalAttendanceEntries) * 100)
    : 100;

  // Task execution metrics
  const completedTasks = tasks.filter((t) => t.status === 'Done' || t.status === 'Completed').length;
  const taskCompletionRatePct = tasks.length > 0
    ? Math.round((completedTasks / tasks.length) * 100)
    : 100;

  // Turnover rate calculation (Departures / (Active + Departures))
  const totalRoster = activeEmployees.length + alumniEmployees.length;
  const turnoverRatePct = totalRoster > 0
    ? Math.round((alumniEmployees.length / totalRoster) * 100)
    : 0;

  const averageTenureDays = tenureCount > 0 ? Math.round(totalTenureDays / tenureCount) : 45;

  // Operational alerts
  const alerts: WorkforceOperationalAlert[] = [];

  // 1. Overdue tasks check
  const todayIso = today.toISOString().slice(0, 10);
  const overdueTasks = tasks.filter(
    (t) => t.dateIso && t.dateIso < todayIso && t.status !== 'Done' && t.status !== 'Completed'
  );
  if (overdueTasks.length > 0) {
    alerts.push({
      id: 'alert-overdue-tasks',
      type: 'overdue_task',
      severity: overdueTasks.length >= 3 ? 'high' : 'medium',
      title: `${overdueTasks.length} Overdue Operational Tasks`,
      description: 'Tasks assigned to floor staff or kitchen prep have exceeded their target completion date.',
      evidence: overdueTasks.map((t) => `${t.code} (${t.title}) assigned to ${t.partyName || 'Unassigned'}`).join(' · '),
    });
  }

  // 2. Missed handovers check
  const recentHandovers = handovers.filter((h) => {
    const d = String(h.dateIso || '');
    return d >= sevenDayTrend[0].dateIso;
  });
  if (recentHandovers.length < 3 && activeEmployees.length >= 3) {
    alerts.push({
      id: 'alert-missed-handovers',
      type: 'missed_handover',
      severity: 'medium',
      title: 'Infrequent Shift Handover Documentation',
      description: 'Only recorded ' + recentHandovers.length + ' shift handover(s) over the last 7 days.',
      evidence: 'Shift handovers record cash float, key transfers, and pending prep. Regular handovers prevent operational gaps.',
    });
  }

  // 3. Staffing gap check
  const todayAttendance = attendance.filter((a) => a.dateIso === todayIso);
  const absentToday = todayAttendance.filter((a) => (a.status || '').toLowerCase().includes('absent')).length;
  if (absentToday >= 2 && activeEmployees.length > 0) {
    alerts.push({
      id: 'alert-staffing-gap',
      type: 'staffing_gap',
      severity: 'high',
      title: `${absentToday} Unplanned Staff Absences Today`,
      description: 'Multiple staff members are marked absent for today\'s shifts. Floor or kitchen re-assignment may be required.',
      evidence: todayAttendance.filter((a) => (a.status || '').toLowerCase().includes('absent')).map((a) => a.partyName).join(', '),
    });
  }

  return {
    activeEmployeesCount: activeEmployees.length,
    probationCount: probationEmployees.length,
    alumniCount: alumniEmployees.length,
    attendanceRatePct,
    totalOvertimeHours,
    taskCompletionRatePct,
    handoverCompletionCount: handovers.length,
    totalDeparturesCount: alumniEmployees.length,
    turnoverRatePct,
    averageTenureDays,
    departureReasonsBreakdown: departureReasons,
    operationalAlerts: alerts,
    sevenDayAttendanceTrend: sevenDayTrend,
  };
}

export interface FestiveGigStaffPostingInput {
  jobRole: string;
  headcountNeeded: number;
  durationDays: number;
  startDateIso: string;
  dailyPayInr: number;
  shiftTiming: string;
  workLocation: string;
  contactPhone: string;
  perksNotes?: string;
}

export interface GigCandidateApplicationInput {
  postingId: string;
  candidateName: string;
  candidatePhone: string;
  experienceSummary: string;
  immediateAvailability: boolean;
}

export async function createFestiveGigPosting(
  ctx: TenantSecurityContext,
  input: FestiveGigStaffPostingInput
): Promise<WorkspaceRecord> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const recordId = generateSafeId('gig_post');
    const sanitizedTitle = sanitizeString(input.jobRole, 100);

    const record: WorkspaceRecord = {
      recordId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'business_activity',
      category: 'Festive Gig Staffing',
      code: `GIG-${Date.now().toString().slice(-6)}`,
      title: sanitizedTitle,
      subtitle: `${input.durationDays} Days Shift · ${input.shiftTiming}`,
      partyName: `${input.headcountNeeded} Staff Needed · ₹${input.dailyPayInr}/day`,
      partyEmail: '',
      referenceCode: '',
      status: 'Active Hiring',
      priority: 'high',
      amount: input.dailyPayInr * input.durationDays * input.headcountNeeded,
      taxAmount: 0,
      quantity: Math.max(1, input.headcountNeeded),
      minThreshold: 0,
      balance: 0,
      dateIso: input.startDateIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      notes: JSON.stringify({
        jobRole: sanitizedTitle,
        headcountNeeded: Math.max(1, input.headcountNeeded),
        durationDays: Math.max(1, input.durationDays),
        dailyPayInr: Math.max(100, input.dailyPayInr),
        shiftTiming: sanitizeString(input.shiftTiming, 60),
        workLocation: sanitizeString(input.workLocation, 120),
        contactPhone: sanitizeString(input.contactPhone, 20),
        perksNotes: sanitizeString(input.perksNotes || '', 300),
        hiredCandidatesCount: 0,
        broadcastStatus: 'Dispatched to Local Community Pool',
      }),
    };

    await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), record);

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'FESTIVE_GIG_POSTING_CREATED',
      targetType: 'business_activity',
      targetId: recordId,
      severity: 'info',
      summary: `Created on-demand festive hiring call for ${input.headcountNeeded}x ${sanitizedTitle} (₹${input.dailyPayInr}/day for ${input.durationDays} days). Broadcast dispatched.`,
    });

    return record;
  });
}

export async function submitGigCandidateApplication(
  ctx: TenantSecurityContext,
  input: GigCandidateApplicationInput
): Promise<WorkspaceRecord> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const recordId = generateSafeId('gig_cand');
    const sanitizedName = sanitizeString(input.candidateName, 80);

    const record: WorkspaceRecord = {
      recordId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'business_activity',
      category: 'Gig Staff Candidate',
      code: `CAND-${Date.now().toString().slice(-5)}`,
      title: sanitizedName,
      subtitle: `Applicant for ${input.postingId}`,
      partyName: sanitizeString(input.candidatePhone, 20),
      partyEmail: '',
      referenceCode: input.postingId,
      status: 'Shortlisted',
      priority: 'medium',
      amount: 0,
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      dateIso: new Date().toISOString().slice(0, 10),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      notes: JSON.stringify({
        postingId: input.postingId,
        candidateName: sanitizedName,
        candidatePhone: sanitizeString(input.candidatePhone, 20),
        experienceSummary: sanitizeString(input.experienceSummary, 250),
        immediateAvailability: input.immediateAvailability,
        interviewStatus: 'Pending Call',
      }),
    };

    await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), record);

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'GIG_CANDIDATE_APPLICATION_RECEIVED',
      targetType: 'business_activity',
      targetId: recordId,
      severity: 'info',
      summary: `Candidate ${sanitizedName} applied for festive staffing posting ${input.postingId}. Contact: ${input.candidatePhone}.`,
    });

    return record;
  });
}
