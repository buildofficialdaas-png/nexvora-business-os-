import { getBusinessTypeConfig } from '../config/businessTypes';
import { db, doc, serverTimestamp, writeBatch } from '../lib/firebase';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors';
import {
  generateSafeId,
  sanitizeString,
  withTenantWriteGuard,
} from '../security/primitives';
import type {
  ActivityLinkedModule,
  BusinessActivityStatus,
  BusinessActivityStructuredPayload,
  BusinessActivityType,
  BusinessType,
  CalendarEventStatus,
  CalendarEventStructuredPayload,
  CalendarEventType,
  NavigationSectionId,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain';
import { writeAuditLog } from './workspaceService';

export type UnifiedCalendarSourceKind =
  | 'calendar_event'
  | 'business_activity'
  | 'surfaced_crm'
  | 'surfaced_sales'
  | 'surfaced_project'
  | 'surfaced_task'
  | 'surfaced_support_sla';

export interface UnifiedCalendarItem {
  id: string;
  code: string;
  title: string;
  typeLabel: string;
  sourceKind: UnifiedCalendarSourceKind;
  sourceBadgeLabel: string;
  isSurfacedNonDuplicated: boolean;
  dateIso: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  locationOrLink: string;
  attendees: string[];
  assignedEmployeeName: string;
  assignedEmployeeEmail: string;
  customerCode: string;
  customerName: string;
  contactEmail: string;
  projectCode: string;
  projectTitle: string;
  linkedModule: ActivityLinkedModule;
  linkedModuleLabel: string;
  linkedRecordCode: string;
  navigateSection: NavigationSectionId;
  status: string;
  priority: string;
  notes: string;
  outcomeText: string;
  reminderMinutesBefore: number;
  reminderNotified: boolean;
  isCompleted: boolean;
  isCancelled: boolean;
  isOverdue: boolean;
  isToday: boolean;
  isUpcoming: boolean;
  daysFromToday: number;
  rawRecord: WorkspaceRecord;
}

export function computeEndTime(startTime: string, durationMinutes: number): string {
  const cleanStart = /^\d{2}:\d{2}$/.test(startTime) ? startTime : '10:00';
  const [hStr, mStr] = cleanStart.split(':');
  const startTotalMins =
    Math.min(23, Math.max(0, Number(hStr) || 10)) * 60 +
    Math.min(59, Math.max(0, Number(mStr) || 0));
  const endTotalMins = (startTotalMins + Math.max(15, Number(durationMinutes) || 30)) % (24 * 60);
  const endH = String(Math.floor(endTotalMins / 60)).padStart(2, '0');
  const endM = String(endTotalMins % 60).padStart(2, '0');
  return `${endH}:${endM}`;
}

export function addDaysIso(baseDateIso: string, daysOffset: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(baseDateIso)
    ? new Date(`${baseDateIso}T00:00:00`)
    : new Date();
  base.setDate(base.getDate() + daysOffset);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysIso(targetDateIso: string, todayIso: string): number {
  const cleanTarget = /^\d{4}-\d{2}-\d{2}$/.test(targetDateIso)
    ? targetDateIso
    : todayIso;
  const tMs = new Date(`${cleanTarget}T00:00:00`).getTime();
  const cMs = new Date(`${todayIso}T00:00:00`).getTime();
  return Math.round((tMs - cMs) / 86_400_000);
}

export function getLinkedModuleLabel(mod: ActivityLinkedModule): string {
  switch (mod) {
    case 'crm':
      return 'Customers & CRM';
    case 'marketing_campaigns':
      return 'Marketing & Campaigns';
    case 'ecommerce_orders':
      return 'E-Commerce & Online Orders';
    case 'sales_pos':
      return 'Sales, Quotes & POS';
    case 'hr_projects':
      return 'Projects, Tasks & HR';
    case 'documents_helpdesk':
      return 'Helpdesk SLA & Vault';
    case 'inventory':
      return 'Inventory & Stock';
    case 'manufacturing':
      return 'Manufacturing & BOMs';
    case 'assets_equipment':
      return 'Assets & Equipment';
    default:
      return 'General Workspace';
  }
}

export function getNavigationForLinkedModule(mod: ActivityLinkedModule): NavigationSectionId {
  switch (mod) {
    case 'crm':
      return 'crm';
    case 'marketing_campaigns':
      return 'marketing_campaigns';
    case 'ecommerce_orders':
      return 'ecommerce_orders';
    case 'sales_pos':
      return 'sales_pos';
    case 'hr_projects':
      return 'hr_projects';
    case 'documents_helpdesk':
      return 'documents_helpdesk';
    case 'inventory':
      return 'inventory';
    case 'manufacturing':
      return 'manufacturing';
    case 'assets_equipment':
      return 'assets_equipment';
    default:
      return 'calendar_activities';
  }
}

export function serializeCalendarEventPayload(
  payload: CalendarEventStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseCalendarEventPayload(
  record: WorkspaceRecord
): CalendarEventStructuredPayload {
  const fallbackDate =
    record.dateIso && record.dateIso.length >= 10
      ? record.dateIso.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<CalendarEventStructuredPayload>;
      const startTime = parsed.startTime || '10:00';
      const durationMinutes = Number(parsed.durationMinutes) || record.quantity || 45;
      return {
        eventType: (parsed.eventType as CalendarEventType) || (record.category as CalendarEventType) || 'Meeting',
        dateIso: parsed.dateIso || fallbackDate,
        startTime,
        endTime: parsed.endTime || computeEndTime(startTime, durationMinutes),
        durationMinutes,
        locationOrLink: parsed.locationOrLink || record.subtitle || 'meet.nexvora.app/executive-sync',
        attendees: Array.isArray(parsed.attendees) ? parsed.attendees : [],
        assignedEmployeeId: parsed.assignedEmployeeId || '',
        assignedEmployeeName: parsed.assignedEmployeeName || record.partyName || 'Ananya Deshmukh',
        assignedEmployeeEmail: parsed.assignedEmployeeEmail || record.partyEmail || '',
        customerRecordId: parsed.customerRecordId || '',
        customerCode: parsed.customerCode || '',
        customerName: parsed.customerName || '',
        contactEmail: parsed.contactEmail || '',
        projectRecordId: parsed.projectRecordId || '',
        projectCode: parsed.projectCode || record.referenceCode || '',
        projectTitle: parsed.projectTitle || '',
        linkedModule: (parsed.linkedModule as ActivityLinkedModule) || 'crm',
        linkedRecordId: parsed.linkedRecordId || '',
        linkedRecordCode: parsed.linkedRecordCode || record.referenceCode || '',
        reminderMinutesBefore: Number(parsed.reminderMinutesBefore) || record.minThreshold || 30,
        reminderNotified: Boolean(parsed.reminderNotified),
        notes: parsed.notes || '',
        outcomeSummary: parsed.outcomeSummary || '',
      };
    }
  } catch {
    // Fallback below
  }

  const duration = record.quantity || 45;
  return {
    eventType: (record.category as CalendarEventType) || 'Meeting',
    dateIso: fallbackDate,
    startTime: '10:00',
    endTime: computeEndTime('10:00', duration),
    durationMinutes: duration,
    locationOrLink: record.subtitle || 'Virtual Briefing Room',
    attendees: record.partyName ? [record.partyName] : [],
    assignedEmployeeId: '',
    assignedEmployeeName: record.partyName || 'Ananya Deshmukh',
    assignedEmployeeEmail: record.partyEmail || '',
    customerRecordId: '',
    customerCode: '',
    customerName: '',
    contactEmail: '',
    projectRecordId: '',
    projectCode: record.referenceCode || '',
    projectTitle: '',
    linkedModule: 'crm',
    linkedRecordId: '',
    linkedRecordCode: record.referenceCode || '',
    reminderMinutesBefore: record.minThreshold || 30,
    reminderNotified: false,
    notes: record.notes || '',
    outcomeSummary: '',
  };
}

export function serializeBusinessActivityPayload(
  payload: BusinessActivityStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseBusinessActivityPayload(
  record: WorkspaceRecord
): BusinessActivityStructuredPayload {
  const fallbackDate =
    record.dateIso && record.dateIso.length >= 10
      ? record.dateIso.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<BusinessActivityStructuredPayload>;
      return {
        activityType:
          (parsed.activityType as BusinessActivityType) ||
          (record.category as BusinessActivityType) ||
          'Follow-Up',
        dueDateIso: parsed.dueDateIso || fallbackDate,
        dueTime: parsed.dueTime || '11:30',
        durationMinutes: Number(parsed.durationMinutes) || record.quantity || 30,
        locationOrLink: parsed.locationOrLink || record.subtitle || 'Phone / Video Follow-Up',
        attendees: Array.isArray(parsed.attendees) ? parsed.attendees : [],
        assignedEmployeeName: parsed.assignedEmployeeName || record.partyName || 'Ananya Deshmukh',
        assignedEmployeeEmail: parsed.assignedEmployeeEmail || record.partyEmail || '',
        customerCode: parsed.customerCode || '',
        customerName: parsed.customerName || '',
        contactEmail: parsed.contactEmail || '',
        projectCode: parsed.projectCode || '',
        projectTitle: parsed.projectTitle || '',
        salesCode: parsed.salesCode || '',
        ticketCode: parsed.ticketCode || '',
        linkedModule: (parsed.linkedModule as ActivityLinkedModule) || 'crm',
        linkedRecordId: parsed.linkedRecordId || '',
        linkedRecordCode: parsed.linkedRecordCode || record.referenceCode || '',
        linkedRecordTitle: parsed.linkedRecordTitle || '',
        reminderMinutesBefore: Number(parsed.reminderMinutesBefore) || record.minThreshold || 30,
        reminderNotified: Boolean(parsed.reminderNotified),
        notes: parsed.notes || '',
        outcomeLog: parsed.outcomeLog || '',
        completedAtIso: parsed.completedAtIso || '',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    activityType: (record.category as BusinessActivityType) || 'Follow-Up',
    dueDateIso: fallbackDate,
    dueTime: '11:30',
    durationMinutes: record.quantity || 30,
    locationOrLink: record.subtitle || 'Direct Outreach',
    attendees: [],
    assignedEmployeeName: record.partyName || 'Ananya Deshmukh',
    assignedEmployeeEmail: record.partyEmail || '',
    customerCode: '',
    customerName: '',
    contactEmail: '',
    projectCode: '',
    projectTitle: '',
    salesCode: '',
    ticketCode: '',
    linkedModule: 'crm',
    linkedRecordId: '',
    linkedRecordCode: record.referenceCode || '',
    linkedRecordTitle: '',
    reminderMinutesBefore: record.minThreshold || 30,
    reminderNotified: false,
    notes: record.notes || '',
    outcomeLog: '',
    completedAtIso: '',
  };
}

/**
 * Builds the Unified Calendar & Business Activity Feed.
 * Combines:
 * 1. Native `calendar_event` records
 * 2. Native `business_activity` records
 * 3. Automatically surfaced (zero-duplication) items from existing ERP records:
 *    - CRM Leads (`lead`) -> Upcoming CRM Follow-Ups
 *    - Commercial Quotations (`quotation`) -> Sales Quote Follow-Ups
 *    - Active Projects (`project`) -> Project Milestone Deadlines
 *    - Assigned Tasks (`task`) -> Assigned Execution Activities
 *    - Helpdesk Tickets (`support_ticket`) -> Support SLA Deadlines
 */
export function buildUnifiedCalendarAndActivityFeed(
  records: WorkspaceRecord[],
  todayIsoInput?: string
): UnifiedCalendarItem[] {
  const todayIso = todayIsoInput || new Date().toISOString().slice(0, 10);
  const items: UnifiedCalendarItem[] = [];

  for (const rec of records) {
    if (rec.module === 'calendar_event') {
      const meta = parseCalendarEventPayload(rec);
      const isCompleted = rec.status === 'Completed';
      const isCancelled = rec.status === 'Cancelled';
      const daysDiff = diffDaysIso(meta.dateIso, todayIso);
      const isOverdue = !isCompleted && !isCancelled && daysDiff < 0;
      const isToday = daysDiff === 0;
      const isUpcoming = !isCompleted && !isCancelled && daysDiff >= 0;

      items.push({
        id: rec.recordId,
        code: rec.code,
        title: rec.title,
        typeLabel: meta.eventType,
        sourceKind: 'calendar_event',
        sourceBadgeLabel: 'Calendar Event',
        isSurfacedNonDuplicated: false,
        dateIso: meta.dateIso,
        startTime: meta.startTime,
        endTime: meta.endTime,
        durationMinutes: meta.durationMinutes,
        locationOrLink: meta.locationOrLink,
        attendees: meta.attendees,
        assignedEmployeeName: meta.assignedEmployeeName,
        assignedEmployeeEmail: meta.assignedEmployeeEmail,
        customerCode: meta.customerCode,
        customerName: meta.customerName,
        contactEmail: meta.contactEmail,
        projectCode: meta.projectCode,
        projectTitle: meta.projectTitle,
        linkedModule: meta.linkedModule,
        linkedModuleLabel: getLinkedModuleLabel(meta.linkedModule),
        linkedRecordCode:
          meta.linkedRecordCode || meta.customerCode || meta.projectCode || rec.referenceCode,
        navigateSection: getNavigationForLinkedModule(meta.linkedModule),
        status: isOverdue && rec.status === 'Scheduled' ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: meta.notes,
        outcomeText: meta.outcomeSummary,
        reminderMinutesBefore: meta.reminderMinutesBefore,
        reminderNotified: meta.reminderNotified,
        isCompleted,
        isCancelled,
        isOverdue,
        isToday,
        isUpcoming,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'business_activity') {
      const meta = parseBusinessActivityPayload(rec);
      const isCompleted = rec.status === 'Completed';
      const isCancelled = rec.status === 'Cancelled';
      const daysDiff = diffDaysIso(meta.dueDateIso, todayIso);
      const isOverdue = !isCompleted && !isCancelled && daysDiff < 0;
      const isToday = daysDiff === 0;
      const isUpcoming = !isCompleted && !isCancelled && daysDiff >= 0;

      items.push({
        id: rec.recordId,
        code: rec.code,
        title: rec.title,
        typeLabel: meta.activityType,
        sourceKind: 'business_activity',
        sourceBadgeLabel: `Activity · ${meta.activityType}`,
        isSurfacedNonDuplicated: false,
        dateIso: meta.dueDateIso,
        startTime: meta.dueTime,
        endTime: computeEndTime(meta.dueTime, meta.durationMinutes),
        durationMinutes: meta.durationMinutes,
        locationOrLink: meta.locationOrLink,
        attendees: meta.attendees,
        assignedEmployeeName: meta.assignedEmployeeName,
        assignedEmployeeEmail: meta.assignedEmployeeEmail,
        customerCode: meta.customerCode,
        customerName: meta.customerName,
        contactEmail: meta.contactEmail,
        projectCode: meta.projectCode,
        projectTitle: meta.projectTitle,
        linkedModule: meta.linkedModule,
        linkedModuleLabel: getLinkedModuleLabel(meta.linkedModule),
        linkedRecordCode:
          meta.linkedRecordCode ||
          meta.customerCode ||
          meta.projectCode ||
          meta.salesCode ||
          meta.ticketCode ||
          rec.referenceCode,
        navigateSection: getNavigationForLinkedModule(meta.linkedModule),
        status: isOverdue && rec.status !== 'Overdue' ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: meta.notes,
        outcomeText: meta.outcomeLog,
        reminderMinutesBefore: meta.reminderMinutesBefore,
        reminderNotified: meta.reminderNotified,
        isCompleted,
        isCancelled,
        isOverdue,
        isToday,
        isUpcoming,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'lead') {
      // Automatically surface CRM Lead Follow-Ups without duplicating records
      const isConverted =
        rec.status === 'Converted' || rec.status === 'Won' || rec.status === 'Closed';
      const rawDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      // If lead was created today with FOLLOWUP-3D, surface it 2 days ahead or on its dateIso
      const effectiveDate =
        rawDate === todayIso && rec.referenceCode?.includes('3D')
          ? addDaysIso(todayIso, 2)
          : rawDate;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isConverted && daysDiff < 0;

      items.push({
        id: `surf-lead-${rec.recordId}`,
        code: rec.code,
        title: `CRM Lead Follow-Up: ${rec.title}`,
        typeLabel: 'Follow-Up',
        sourceKind: 'surfaced_crm',
        sourceBadgeLabel: 'Auto-Surfaced CRM Lead',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '11:00',
        endTime: '11:30',
        durationMinutes: 30,
        locationOrLink: `CRM Pipeline (${rec.status})`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: rec.code,
        customerName: rec.partyName || rec.title,
        contactEmail: rec.partyEmail || '',
        projectCode: '',
        projectTitle: '',
        linkedModule: 'crm',
        linkedModuleLabel: 'Customers & CRM',
        linkedRecordCode: rec.code,
        navigateSection: 'crm',
        status: isConverted ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: rec.notes || `Deal value: ${rec.amount.toLocaleString()} · Follow up with ${rec.partyName}.`,
        outcomeText: '',
        reminderMinutesBefore: 60,
        reminderNotified: false,
        isCompleted: isConverted,
        isCancelled: false,
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isConverted && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'quotation') {
      // Automatically surface open Sales Quotations for commercial follow-up
      const isDone = rec.status === 'Accepted' || rec.status === 'Converted' || rec.status === 'Rejected';
      const rawDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const effectiveDate = rawDate === todayIso ? addDaysIso(todayIso, 1) : rawDate;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isDone && daysDiff < 0;

      items.push({
        id: `surf-quote-${rec.recordId}`,
        code: rec.code,
        title: `Quote Review & Decision: ${rec.title}`,
        typeLabel: 'Follow-Up',
        sourceKind: 'surfaced_sales',
        sourceBadgeLabel: 'Auto-Surfaced Sales Quote',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '14:00',
        endTime: '14:30',
        durationMinutes: 30,
        locationOrLink: `Commercial Quote ${rec.code}`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: rec.referenceCode || '',
        customerName: rec.partyName || '',
        contactEmail: rec.partyEmail || '',
        projectCode: '',
        projectTitle: '',
        linkedModule: 'sales_pos',
        linkedModuleLabel: 'Sales, Quotes & POS',
        linkedRecordCode: rec.code,
        navigateSection: 'sales_pos',
        status: isDone ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: rec.notes || `${rec.subtitle} · Total: ${(rec.amount + rec.taxAmount).toLocaleString()}`,
        outcomeText: '',
        reminderMinutesBefore: 60,
        reminderNotified: false,
        isCompleted: isDone,
        isCancelled: false,
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isDone && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'project') {
      // Automatically surface Project Milestone Deadlines
      const isCompleted = rec.status === 'Completed' || rec.status === 'Delivered';
      const rawDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const effectiveDate = rawDate === todayIso ? addDaysIso(todayIso, 3) : rawDate;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isCompleted && daysDiff < 0;

      items.push({
        id: `surf-prj-${rec.recordId}`,
        code: rec.code,
        title: `Project Milestone Deadline: ${rec.title}`,
        typeLabel: 'Milestone Review',
        sourceKind: 'surfaced_project',
        sourceBadgeLabel: 'Auto-Surfaced Project Milestone',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '16:00',
        endTime: '17:00',
        durationMinutes: 60,
        locationOrLink: `Project Board · ${rec.minThreshold}% Complete`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: rec.partyName || 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: rec.referenceCode || '',
        customerName: rec.subtitle.replace('Client: ', ''),
        contactEmail: rec.partyEmail || '',
        projectCode: rec.code,
        projectTitle: rec.title,
        linkedModule: 'hr_projects',
        linkedModuleLabel: 'Projects, Tasks & HR',
        linkedRecordCode: rec.code,
        navigateSection: 'hr_projects',
        status: isCompleted ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: rec.notes || `Milestone progress: ${rec.minThreshold}% · Remaining budget: ${rec.balance.toLocaleString()}`,
        outcomeText: '',
        reminderMinutesBefore: 120,
        reminderNotified: false,
        isCompleted,
        isCancelled: false,
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isCompleted && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'task') {
      // Automatically surface Assigned Execution Tasks
      const isCompleted = rec.status === 'Completed' || rec.status === 'Done';
      const effectiveDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isCompleted && daysDiff < 0;

      items.push({
        id: `surf-tsk-${rec.recordId}`,
        code: rec.code,
        title: `Assigned Task: ${rec.title}`,
        typeLabel: 'Task',
        sourceKind: 'surfaced_task',
        sourceBadgeLabel: 'Auto-Surfaced Assigned Task',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '15:00',
        endTime: '16:00',
        durationMinutes: 60,
        locationOrLink: `Kanban Task · ${rec.referenceCode || rec.category}`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: rec.partyName || 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: '',
        customerName: '',
        contactEmail: '',
        projectCode: rec.referenceCode || rec.category || '',
        projectTitle: rec.subtitle || '',
        linkedModule: 'hr_projects',
        linkedModuleLabel: 'Projects, Tasks & HR',
        linkedRecordCode: rec.code,
        navigateSection: 'hr_projects',
        status: isCompleted ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: rec.notes || `Logged ${rec.taxAmount}h / ${rec.amount}h estimated.`,
        outcomeText: '',
        reminderMinutesBefore: 30,
        reminderNotified: false,
        isCompleted,
        isCancelled: false,
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isCompleted && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'support_ticket') {
      // Automatically surface Support SLA Deadlines
      const isResolved = rec.status === 'Resolved' || rec.status === 'Closed';
      const effectiveDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isResolved && daysDiff < 0;

      items.push({
        id: `surf-tkt-${rec.recordId}`,
        code: rec.code,
        title: `Support SLA Deadline: ${rec.title}`,
        typeLabel: 'SLA Check-In',
        sourceKind: 'surfaced_support_sla',
        sourceBadgeLabel: 'Auto-Surfaced Helpdesk SLA',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '17:00',
        endTime: '17:30',
        durationMinutes: 30,
        locationOrLink: `Helpdesk SLA Queue (${rec.subtitle || 'Target: 12h'})`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: rec.referenceCode || '',
        customerName: rec.partyName || '',
        contactEmail: rec.partyEmail || '',
        projectCode: '',
        projectTitle: '',
        linkedModule: 'documents_helpdesk',
        linkedModuleLabel: 'Helpdesk SLA & Vault',
        linkedRecordCode: rec.code,
        navigateSection: 'documents_helpdesk',
        status: isResolved ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'critical',
        notes: rec.notes || `SLA target: ${rec.amount}h · Elapsed: ${rec.taxAmount}h.`,
        outcomeText: '',
        reminderMinutesBefore: 15,
        reminderNotified: false,
        isCompleted: isResolved,
        isCancelled: false,
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isResolved && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'campaign') {
      const isCompleted = rec.status === 'Completed' || rec.status === 'Archived';
      const effectiveDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isCompleted && daysDiff < 0;

      items.push({
        id: `surf-cmp-${rec.recordId}`,
        code: rec.code,
        title: `Campaign Milestone: ${rec.title}`,
        typeLabel: 'Follow-Up',
        sourceKind: 'surfaced_crm',
        sourceBadgeLabel: 'Auto-Surfaced Campaign',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '10:30',
        endTime: '11:00',
        durationMinutes: 30,
        locationOrLink: `Campaign Hub (${rec.category || 'Marketing'})`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: rec.partyName || 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: rec.referenceCode || '',
        customerName: rec.subtitle || 'Target Segment',
        contactEmail: rec.partyEmail || '',
        projectCode: '',
        projectTitle: '',
        linkedModule: 'marketing_campaigns',
        linkedModuleLabel: 'Marketing & Campaigns',
        linkedRecordCode: rec.code,
        navigateSection: 'marketing_campaigns',
        status: isCompleted ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: `Budget: ${rec.amount.toLocaleString()} · Spend: ${rec.taxAmount.toLocaleString()} · Leads: ${rec.quantity}`,
        outcomeText: '',
        reminderMinutesBefore: 60,
        reminderNotified: false,
        isCompleted,
        isCancelled: false,
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isCompleted && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'online_order') {
      const isDone =
        rec.status === 'Delivered' || rec.status === 'Cancelled / Returned';
      const effectiveDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isDone && daysDiff < 0;

      items.push({
        id: `surf-ecm-${rec.recordId}`,
        code: rec.code,
        title: `Online Order Dispatch: ${rec.title}`,
        typeLabel: 'Task',
        sourceKind: 'surfaced_sales',
        sourceBadgeLabel: 'Auto-Surfaced Online Order',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '12:00',
        endTime: '12:30',
        durationMinutes: 30,
        locationOrLink: `Storefront Fulfillment (${rec.status})`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: rec.referenceCode || '',
        customerName: rec.partyName || '',
        contactEmail: rec.partyEmail || '',
        projectCode: '',
        projectTitle: '',
        linkedModule: 'ecommerce_orders',
        linkedModuleLabel: 'E-Commerce & Online Orders',
        linkedRecordCode: rec.code,
        navigateSection: 'ecommerce_orders',
        status: isDone ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'high',
        notes: `${rec.subtitle} · Qty: ${rec.quantity} · Total: ${(rec.amount + rec.taxAmount).toLocaleString()}`,
        outcomeText: '',
        reminderMinutesBefore: 30,
        reminderNotified: false,
        isCompleted: isDone,
        isCancelled: rec.status === 'Cancelled / Returned',
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isDone && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    } else if (rec.module === 'asset_maintenance') {
      const isDone = rec.status === 'Completed' || rec.status === 'Cancelled';
      const effectiveDate =
        rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso.slice(0, 10))
          ? rec.dateIso.slice(0, 10)
          : todayIso;
      const daysDiff = diffDaysIso(effectiveDate, todayIso);
      const isOverdue = !isDone && daysDiff < 0;

      items.push({
        id: `surf-mnt-${rec.recordId}`,
        code: rec.code,
        title: `Asset Maintenance: ${rec.title}`,
        typeLabel: 'Site / Floor Check',
        sourceKind: 'surfaced_task',
        sourceBadgeLabel: 'Auto-Surfaced Asset Service',
        isSurfacedNonDuplicated: true,
        dateIso: effectiveDate,
        startTime: '13:00',
        endTime: '14:00',
        durationMinutes: 60,
        locationOrLink: `Asset ${rec.referenceCode} (${rec.category})`,
        attendees: rec.partyName ? [rec.partyName] : [],
        assignedEmployeeName: rec.partyName || 'Ananya Deshmukh',
        assignedEmployeeEmail: rec.partyEmail || '',
        customerCode: '',
        customerName: '',
        contactEmail: '',
        projectCode: rec.referenceCode || '',
        projectTitle: rec.subtitle || '',
        linkedModule: 'assets_equipment',
        linkedModuleLabel: 'Assets & Equipment',
        linkedRecordCode: rec.code,
        navigateSection: 'assets_equipment',
        status: isDone ? 'Completed' : isOverdue ? 'Overdue' : rec.status,
        priority: rec.priority || 'medium',
        notes: `${rec.subtitle} · Cost: ${(rec.amount + rec.taxAmount).toLocaleString()}`,
        outcomeText: '',
        reminderMinutesBefore: 60,
        reminderNotified: false,
        isCompleted: isDone,
        isCancelled: rec.status === 'Cancelled',
        isOverdue,
        isToday: daysDiff === 0,
        isUpcoming: !isDone && daysDiff >= 0,
        daysFromToday: daysDiff,
        rawRecord: rec,
      });
    }
  }

  return items.sort((a, b) => {
    const cmpDate = a.dateIso.localeCompare(b.dateIso);
    if (cmpDate !== 0) return cmpDate;
    return a.startTime.localeCompare(b.startTime);
  });
}

function buildRawRecordDoc(
  ctx: TenantSecurityContext,
  recordId: string,
  fields: {
    module: WorkspaceRecord['module'];
    code: string;
    title: string;
    subtitle: string;
    status: string;
    category: string;
    priority: string;
    amount: number;
    taxAmount: number;
    quantity: number;
    minThreshold: number;
    balance: number;
    partyName: string;
    partyEmail: string;
    referenceCode: string;
    dateIso: string;
    notes: string;
  }
) {
  return {
    recordId,
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    module: fields.module,
    code: sanitizeString(fields.code || 'CAL-001', 80),
    title: sanitizeString(fields.title || 'Untitled', 160),
    subtitle: sanitizeString(fields.subtitle || '', 160),
    status: sanitizeString(fields.status || 'Scheduled', 40),
    category: sanitizeString(fields.category || 'Meeting', 80),
    priority: sanitizeString(fields.priority || 'high', 30),
    amount: Number.isFinite(fields.amount) ? Number(fields.amount) : 0,
    taxAmount: Number.isFinite(fields.taxAmount) ? Number(fields.taxAmount) : 0,
    quantity: Number.isFinite(fields.quantity) ? Number(fields.quantity) : 0,
    minThreshold: Number.isFinite(fields.minThreshold) ? Number(fields.minThreshold) : 0,
    balance: Number.isFinite(fields.balance) ? Number(fields.balance) : 0,
    partyName: sanitizeString(fields.partyName || '', 120),
    partyEmail: sanitizeString(fields.partyEmail || '', 254),
    referenceCode: sanitizeString(fields.referenceCode || '', 80),
    dateIso: sanitizeString(fields.dateIso || new Date().toISOString().slice(0, 10), 40),
    notes: sanitizeString(fields.notes || '', 2000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Creates a Calendar Event with full metadata (title, type, date/time, duration, location/meeting link,
 * attendees, assigned employee, customer/contact, project, and notes).
 */
export async function createCalendarEvent(
  ctx: TenantSecurityContext,
  input: {
    title: string;
    eventType: CalendarEventType;
    dateIso: string;
    startTime: string;
    durationMinutes: number;
    locationOrLink: string;
    attendees: string[];
    assignedEmployeeName: string;
    assignedEmployeeEmail?: string;
    customerCode?: string;
    customerName?: string;
    contactEmail?: string;
    projectCode?: string;
    projectTitle?: string;
    linkedModule?: ActivityLinkedModule;
    priority?: string;
    reminderMinutesBefore?: number;
    notes?: string;
    createReminderNotification?: boolean;
  }
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (!input.title.trim()) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Calendar event title is required.');
    }

    const evtId = generateSafeId('evt');
    const evtCode = `EVT-${Date.now().toString().slice(-5)}`;
    const cleanDate =
      input.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(input.dateIso)
        ? input.dateIso
        : new Date().toISOString().slice(0, 10);
    const cleanStart = /^\d{2}:\d{2}$/.test(input.startTime) ? input.startTime : '10:00';
    const cleanDuration = Math.max(15, Math.min(720, Number(input.durationMinutes) || 45));
    const endTime = computeEndTime(cleanStart, cleanDuration);
    const reminderMins = Math.max(5, Number(input.reminderMinutesBefore) || 30);

    const cleanAttendees = input.attendees
      .map((a) => sanitizeString(a, 80))
      .filter(Boolean)
      .slice(0, 12);

    const payload: CalendarEventStructuredPayload = {
      eventType: input.eventType || 'Meeting',
      dateIso: cleanDate,
      startTime: cleanStart,
      endTime,
      durationMinutes: cleanDuration,
      locationOrLink: sanitizeString(
        input.locationOrLink || 'meet.nexvora.app/live-session',
        160
      ),
      attendees: cleanAttendees,
      assignedEmployeeId: '',
      assignedEmployeeName: sanitizeString(
        input.assignedEmployeeName || ctx.actorName || 'Ananya Deshmukh',
        120
      ),
      assignedEmployeeEmail: sanitizeString(
        input.assignedEmployeeEmail || ctx.actorEmail || '',
        254
      ),
      customerRecordId: '',
      customerCode: sanitizeString(input.customerCode || '', 80),
      customerName: sanitizeString(input.customerName || '', 120),
      contactEmail: sanitizeString(input.contactEmail || '', 254),
      projectRecordId: '',
      projectCode: sanitizeString(input.projectCode || '', 80),
      projectTitle: sanitizeString(input.projectTitle || '', 120),
      linkedModule: input.linkedModule || (input.projectCode ? 'hr_projects' : 'crm'),
      linkedRecordId: '',
      linkedRecordCode: sanitizeString(
        input.customerCode || input.projectCode || evtCode,
        80
      ),
      reminderMinutesBefore: reminderMins,
      reminderNotified: Boolean(input.createReminderNotification),
      notes: sanitizeString(input.notes || '', 600),
      outcomeSummary: '',
    };

    const batch = writeBatch(db);

    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', evtId),
      buildRawRecordDoc(ctx, evtId, {
        module: 'calendar_event',
        code: evtCode,
        title: input.title.trim(),
        subtitle: `${cleanStart}–${endTime} (${cleanDuration}m) · ${payload.locationOrLink}`,
        status: 'Scheduled',
        category: payload.eventType,
        priority: input.priority || 'high',
        amount: cleanDuration,
        taxAmount: cleanAttendees.length,
        quantity: cleanDuration,
        minThreshold: reminderMins,
        balance: 0,
        partyName: payload.assignedEmployeeName,
        partyEmail: payload.contactEmail || payload.assignedEmployeeEmail,
        referenceCode: payload.customerCode || payload.projectCode || evtCode,
        dateIso: cleanDate,
        notes: serializeCalendarEventPayload(payload),
      })
    );

    if (input.createReminderNotification) {
      const ntfId = generateSafeId('ntf');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', ntfId),
        buildRawRecordDoc(ctx, ntfId, {
          module: 'notification',
          code: `REM-${evtCode.replace('EVT-', '')}`,
          title: `Reminder (${reminderMins}m before): ${input.title.trim()}`,
          subtitle: `${cleanDate} at ${cleanStart} · Assigned: ${payload.assignedEmployeeName}`,
          status: 'Unread',
          category: 'Calendar Reminder',
          priority: input.priority || 'high',
          amount: reminderMins,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: payload.assignedEmployeeName,
          partyEmail: payload.contactEmail || '',
          referenceCode: evtCode,
          dateIso: cleanDate,
          notes: `Location/Link: ${payload.locationOrLink}${
            payload.customerName ? ` · Client: ${payload.customerName}` : ''
          }${payload.projectTitle ? ` · Project: ${payload.projectTitle}` : ''}`,
        })
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'calendar.event_created',
      targetType: 'calendar_event',
      targetId: evtId,
      summary: `Scheduled ${payload.eventType} [${evtCode}] "${input.title.trim()}" on ${cleanDate} ${cleanStart}-${endTime} assigned to ${payload.assignedEmployeeName}.`,
      severity: 'info',
    });

    return evtId;
  });
}

/**
 * Updates a Calendar Event's status, schedule, assignee, or completion outcome.
 */
export async function updateCalendarEvent(
  ctx: TenantSecurityContext,
  record: WorkspaceRecord,
  updates: {
    status?: CalendarEventStatus;
    dateIso?: string;
    startTime?: string;
    durationMinutes?: number;
    locationOrLink?: string;
    assignedEmployeeName?: string;
    outcomeSummary?: string;
  }
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const meta = parseCalendarEventPayload(record);
    const nextDate = updates.dateIso || meta.dateIso;
    const nextStart = updates.startTime || meta.startTime;
    const nextDuration =
      updates.durationMinutes !== undefined
        ? Math.max(15, Number(updates.durationMinutes) || 45)
        : meta.durationMinutes;
    const nextEnd = computeEndTime(nextStart, nextDuration);
    const nextLocation =
      updates.locationOrLink !== undefined
        ? sanitizeString(updates.locationOrLink, 160)
        : meta.locationOrLink;
    const nextAssignee =
      updates.assignedEmployeeName !== undefined
        ? sanitizeString(updates.assignedEmployeeName, 120)
        : meta.assignedEmployeeName;
    const nextStatus = updates.status || (record.status as CalendarEventStatus);

    const updatedPayload: CalendarEventStructuredPayload = {
      ...meta,
      dateIso: nextDate,
      startTime: nextStart,
      endTime: nextEnd,
      durationMinutes: nextDuration,
      locationOrLink: nextLocation,
      assignedEmployeeName: nextAssignee,
      outcomeSummary:
        updates.outcomeSummary !== undefined
          ? sanitizeString(updates.outcomeSummary, 400)
          : meta.outcomeSummary,
    };

    try {
      await writeBatch(db)
        .update(doc(db, 'workspaces', ctx.workspaceId, 'records', record.recordId), {
          status: nextStatus,
          dateIso: nextDate,
          subtitle: `${nextStart}–${nextEnd} (${nextDuration}m) · ${nextLocation}`,
          partyName: nextAssignee,
          quantity: nextDuration,
          notes: serializeCalendarEventPayload(updatedPayload),
          updatedAt: serverTimestamp(),
        })
        .commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${record.recordId}`
      );
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'calendar.event_updated',
      targetType: 'calendar_event',
      targetId: record.recordId,
      summary: `Updated Calendar Event ${record.code} ("${record.title}"): Status=${nextStatus}, Date=${nextDate} ${nextStart}, Assignee=${nextAssignee}.`,
      severity: 'info',
    });
  });
}

/**
 * Creates a reusable Business Activity (Call, Meeting, Follow-Up, Task, Reminder, Site/Floor Check, SLA Check-In)
 * linked to Customers/CRM, Sales, Projects, Employees, or Helpdesk.
 */
export async function createBusinessActivity(
  ctx: TenantSecurityContext,
  input: {
    title: string;
    activityType: BusinessActivityType;
    dueDateIso: string;
    dueTime: string;
    durationMinutes: number;
    locationOrLink: string;
    attendees: string[];
    assignedEmployeeName: string;
    assignedEmployeeEmail?: string;
    linkedModule: ActivityLinkedModule;
    linkedRecordCode?: string;
    linkedRecordTitle?: string;
    customerCode?: string;
    customerName?: string;
    contactEmail?: string;
    projectCode?: string;
    projectTitle?: string;
    salesCode?: string;
    ticketCode?: string;
    priority?: string;
    reminderMinutesBefore?: number;
    notes?: string;
    createReminderNotification?: boolean;
  }
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (!input.title.trim()) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Business activity title is required.');
    }

    const actId = generateSafeId('act');
    const actCode = `ACT-${Date.now().toString().slice(-5)}`;
    const cleanDate =
      input.dueDateIso && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDateIso)
        ? input.dueDateIso
        : new Date().toISOString().slice(0, 10);
    const cleanTime = /^\d{2}:\d{2}$/.test(input.dueTime) ? input.dueTime : '11:30';
    const cleanDuration = Math.max(10, Math.min(480, Number(input.durationMinutes) || 30));
    const reminderMins = Math.max(5, Number(input.reminderMinutesBefore) || 30);

    const cleanAttendees = input.attendees
      .map((a) => sanitizeString(a, 80))
      .filter(Boolean)
      .slice(0, 10);

    const primaryRefCode = sanitizeString(
      input.linkedRecordCode ||
        input.customerCode ||
        input.projectCode ||
        input.salesCode ||
        input.ticketCode ||
        actCode,
      80
    );

    const payload: BusinessActivityStructuredPayload = {
      activityType: input.activityType || 'Follow-Up',
      dueDateIso: cleanDate,
      dueTime: cleanTime,
      durationMinutes: cleanDuration,
      locationOrLink: sanitizeString(
        input.locationOrLink || `${getLinkedModuleLabel(input.linkedModule)} Touchpoint`,
        160
      ),
      attendees: cleanAttendees,
      assignedEmployeeName: sanitizeString(
        input.assignedEmployeeName || ctx.actorName || 'Ananya Deshmukh',
        120
      ),
      assignedEmployeeEmail: sanitizeString(
        input.assignedEmployeeEmail || ctx.actorEmail || '',
        254
      ),
      customerCode: sanitizeString(input.customerCode || '', 80),
      customerName: sanitizeString(input.customerName || '', 120),
      contactEmail: sanitizeString(input.contactEmail || '', 254),
      projectCode: sanitizeString(input.projectCode || '', 80),
      projectTitle: sanitizeString(input.projectTitle || '', 120),
      salesCode: sanitizeString(input.salesCode || '', 80),
      ticketCode: sanitizeString(input.ticketCode || '', 80),
      linkedModule: input.linkedModule || 'crm',
      linkedRecordId: '',
      linkedRecordCode: primaryRefCode,
      linkedRecordTitle: sanitizeString(input.linkedRecordTitle || '', 120),
      reminderMinutesBefore: reminderMins,
      reminderNotified: Boolean(input.createReminderNotification),
      notes: sanitizeString(input.notes || '', 600),
      outcomeLog: '',
      completedAtIso: '',
    };

    const batch = writeBatch(db);

    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', actId),
      buildRawRecordDoc(ctx, actId, {
        module: 'business_activity',
        code: actCode,
        title: input.title.trim(),
        subtitle: `${payload.activityType} · ${getLinkedModuleLabel(payload.linkedModule)} (${primaryRefCode})`,
        status: 'Planned',
        category: payload.activityType,
        priority: input.priority || 'high',
        amount: cleanDuration,
        taxAmount: cleanAttendees.length,
        quantity: cleanDuration,
        minThreshold: reminderMins,
        balance: 0,
        partyName: payload.assignedEmployeeName,
        partyEmail: payload.contactEmail || payload.assignedEmployeeEmail,
        referenceCode: primaryRefCode,
        dateIso: cleanDate,
        notes: serializeBusinessActivityPayload(payload),
      })
    );

    if (input.createReminderNotification) {
      const ntfId = generateSafeId('ntf');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', ntfId),
        buildRawRecordDoc(ctx, ntfId, {
          module: 'notification',
          code: `REM-${actCode.replace('ACT-', '')}`,
          title: `Activity Reminder (${payload.activityType}): ${input.title.trim()}`,
          subtitle: `Due ${cleanDate} at ${cleanTime} · Linked: ${primaryRefCode}`,
          status: 'Unread',
          category: 'Activity Reminder',
          priority: input.priority || 'high',
          amount: reminderMins,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: payload.assignedEmployeeName,
          partyEmail: payload.contactEmail || '',
          referenceCode: actCode,
          dateIso: cleanDate,
          notes: `${payload.notes || 'Scheduled cross-module activity.'} · Assignee: ${payload.assignedEmployeeName}`,
        })
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'activity.business_activity_created',
      targetType: 'business_activity',
      targetId: actId,
      summary: `Created ${payload.activityType} activity [${actCode}] "${input.title.trim()}" linked to ${getLinkedModuleLabel(payload.linkedModule)} (${primaryRefCode}) due ${cleanDate}.`,
      severity: 'info',
    });

    return actId;
  });
}

/**
 * Updates a Business Activity status, due date, or logs an outcome note.
 */
export async function updateBusinessActivity(
  ctx: TenantSecurityContext,
  record: WorkspaceRecord,
  updates: {
    status?: BusinessActivityStatus;
    dueDateIso?: string;
    dueTime?: string;
    assignedEmployeeName?: string;
    outcomeLog?: string;
  }
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const meta = parseBusinessActivityPayload(record);
    const nextStatus = updates.status || (record.status as BusinessActivityStatus);
    const nextDate = updates.dueDateIso || meta.dueDateIso;
    const nextTime = updates.dueTime || meta.dueTime;
    const nextAssignee =
      updates.assignedEmployeeName !== undefined
        ? sanitizeString(updates.assignedEmployeeName, 120)
        : meta.assignedEmployeeName;
    const nextOutcome =
      updates.outcomeLog !== undefined
        ? sanitizeString(updates.outcomeLog, 400)
        : meta.outcomeLog;
    const completedAtIso =
      nextStatus === 'Completed'
        ? new Date().toISOString().slice(0, 10)
        : meta.completedAtIso;

    const updatedPayload: BusinessActivityStructuredPayload = {
      ...meta,
      dueDateIso: nextDate,
      dueTime: nextTime,
      assignedEmployeeName: nextAssignee,
      outcomeLog: nextOutcome,
      completedAtIso,
    };

    try {
      await writeBatch(db)
        .update(doc(db, 'workspaces', ctx.workspaceId, 'records', record.recordId), {
          status: nextStatus,
          dateIso: nextDate,
          partyName: nextAssignee,
          notes: serializeBusinessActivityPayload(updatedPayload),
          updatedAt: serverTimestamp(),
        })
        .commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${record.recordId}`
      );
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'activity.business_activity_updated',
      targetType: 'business_activity',
      targetId: record.recordId,
      summary: `Updated Business Activity ${record.code} ("${record.title}"): Status=${nextStatus}, Due=${nextDate} ${nextTime}, Assignee=${nextAssignee}.`,
      severity: 'info',
    });
  });
}

/**
 * Emits a tenant-isolated Reminder Notification for any Calendar Event, Business Activity, or Surfaced ERP Deadline.
 */
export async function emitActivityReminderNotification(
  ctx: TenantSecurityContext,
  item: UnifiedCalendarItem
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const batch = writeBatch(db);
    const ntfId = generateSafeId('ntf');
    const today = new Date().toISOString().slice(0, 10);

    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', ntfId),
      buildRawRecordDoc(ctx, ntfId, {
        module: 'notification',
        code: `ALRT-${Date.now().toString().slice(-5)}`,
        title: `${item.isOverdue ? 'OVERDUE ALERT' : 'Upcoming Reminder'}: ${item.title}`,
        subtitle: `${item.dateIso} ${item.startTime} · Assigned: ${item.assignedEmployeeName} · Ref: ${item.code}`,
        status: 'Unread',
        category: item.isOverdue ? 'Overdue Escalation' : 'Activity Reminder',
        priority: item.isOverdue ? 'critical' : item.priority || 'high',
        amount: item.durationMinutes,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: item.assignedEmployeeName,
        partyEmail: item.contactEmail || item.assignedEmployeeEmail,
        referenceCode: item.code,
        dateIso: today,
        notes: `Source: ${item.sourceBadgeLabel} (${item.linkedModuleLabel}) · Location/Link: ${item.locationOrLink}`,
      })
    );

    if (item.rawRecord.module === 'calendar_event') {
      const evtMeta = parseCalendarEventPayload(item.rawRecord);
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', item.rawRecord.recordId), {
        notes: serializeCalendarEventPayload({ ...evtMeta, reminderNotified: true }),
        updatedAt: serverTimestamp(),
      });
    } else if (item.rawRecord.module === 'business_activity') {
      const actMeta = parseBusinessActivityPayload(item.rawRecord);
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', item.rawRecord.recordId), {
        notes: serializeBusinessActivityPayload({ ...actMeta, reminderNotified: true }),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'calendar.reminder_dispatched',
      targetType: item.rawRecord.module,
      targetId: item.rawRecord.recordId,
      summary: `Dispatched ${item.isOverdue ? 'Overdue Escalation' : 'Reminder Notification'} for [${item.code}] "${item.title}" to ${item.assignedEmployeeName}.`,
      severity: item.isOverdue ? 'warning' : 'info',
    });
  });
}

/**
 * Marks a reminder notification as Read / Acknowledged.
 */
export async function acknowledgeReminderNotification(
  ctx: TenantSecurityContext,
  notificationRecord: WorkspaceRecord
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    try {
      await writeBatch(db)
        .update(doc(db, 'workspaces', ctx.workspaceId, 'records', notificationRecord.recordId), {
          status: 'Acknowledged',
          updatedAt: serverTimestamp(),
        })
        .commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${notificationRecord.recordId}`
      );
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'calendar.reminder_acknowledged',
      targetType: 'notification',
      targetId: notificationRecord.recordId,
      summary: `Acknowledged reminder notification ${notificationRecord.code} ("${notificationRecord.title}").`,
      severity: 'info',
    });
  });
}

/**
 * Seeds vertical-adaptive Calendar Events, reusable cross-module Business Activities, and Reminder Notifications.
 */
export async function seedCalendarAndActivitiesSampleData(
  ctx: TenantSecurityContext,
  businessType: BusinessType,
  existingRecords: WorkspaceRecord[]
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const v = getBusinessTypeConfig(businessType);
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = addDaysIso(today, -1);
    const tomorrow = addDaysIso(today, 1);
    const inThreeDays = addDaysIso(today, 3);
    const existingCodes = new Set(existingRecords.map((r) => r.code.toUpperCase()));

    const batch = writeBatch(db);
    let createdCount = 0;

    // 1. Sample Calendar Events (Today, Tomorrow, +3 Days, and Overdue Yesterday)
    const sampleEvents: {
      code: string;
      title: string;
      priority: string;
      status: CalendarEventStatus;
      payload: CalendarEventStructuredPayload;
    }[] = [
      {
        code: 'EVT-2026-101',
        title: `${v.label} Executive Sprint & SLA Alignment`,
        priority: 'high',
        status: 'Scheduled',
        payload: {
          eventType: 'Meeting',
          dateIso: today,
          startTime: '10:00',
          endTime: '10:45',
          durationMinutes: 45,
          locationOrLink: 'meet.nexvora.app/exec-standup',
          attendees: ['Ananya Deshmukh', 'Vikramaditya Rao', 'Rohan Kulkarni'],
          assignedEmployeeId: 'EMP-101',
          assignedEmployeeName: 'Ananya Deshmukh',
          assignedEmployeeEmail: 'ananya@workspace.in',
          customerRecordId: '',
          customerCode: 'CUST-1001',
          customerName: `${v.label} Flagship Client Alpha`,
          contactEmail: 'v.rao@alpha-enterprise.in',
          projectRecordId: '',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          linkedModule: 'hr_projects',
          linkedRecordId: '',
          linkedRecordCode: 'PRJ-2026-01',
          reminderMinutesBefore: 30,
          reminderNotified: true,
          notes: `Review Q4 deliverables, ${v.terminology.catalogEntity} readiness, and milestone sign-off with Flagship Client Alpha.`,
          outcomeSummary: '',
        },
      },
      {
        code: 'EVT-2026-102',
        title: `Live Commercial Walkthrough — ${v.terminology.orderEntity} Expansion`,
        priority: 'critical',
        status: 'Scheduled',
        payload: {
          eventType: 'Demo / Presentation',
          dateIso: today,
          startTime: '14:30',
          endTime: '15:30',
          durationMinutes: 60,
          locationOrLink: 'meet.nexvora.app/zenith-demo-room',
          attendees: ['Ananya Deshmukh', 'Zenith Procurement Team'],
          assignedEmployeeId: 'EMP-101',
          assignedEmployeeName: 'Ananya Deshmukh',
          assignedEmployeeEmail: 'ananya@workspace.in',
          customerRecordId: '',
          customerCode: 'LEAD-2001',
          customerName: 'Zenith Global Corp',
          contactEmail: 'procurement@zenithglobal.in',
          projectRecordId: '',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          linkedModule: 'crm',
          linkedRecordId: '',
          linkedRecordCode: 'LEAD-2001',
          reminderMinutesBefore: 15,
          reminderNotified: true,
          notes: 'Walk through technical architecture, commercial quote QT-2026-101, and onboarding timeline.',
          outcomeSummary: '',
        },
      },
      {
        code: 'EVT-2026-103',
        title: `${v.terminology.workspaceUnit} Quality & Floor Inspection`,
        priority: 'medium',
        status: 'Scheduled',
        payload: {
          eventType: 'Site Visit / Inspection',
          dateIso: tomorrow,
          startTime: '11:00',
          endTime: '12:15',
          durationMinutes: 75,
          locationOrLink: `${v.terminology.defaultWorkCenters[0] || 'Main Operations Bay'}`,
          attendees: ['Rohan Kulkarni', 'Suresh Menon'],
          assignedEmployeeId: 'EMP-102',
          assignedEmployeeName: 'Rohan Kulkarni',
          assignedEmployeeEmail: 'rohan@workspace.in',
          customerRecordId: '',
          customerCode: 'CUST-1002',
          customerName: `Horizon ${v.label} Partners`,
          contactEmail: 'meera@horizonpartners.in',
          projectRecordId: '',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          linkedModule: 'manufacturing',
          linkedRecordId: '',
          linkedRecordCode: 'PRD-2026-101',
          reminderMinutesBefore: 60,
          reminderNotified: false,
          notes: `Inspect batch quality, BOM tolerances, and dispatch packaging for Horizon ${v.label} Partners.`,
          outcomeSummary: '',
        },
      },
      {
        code: 'EVT-2026-104',
        title: `Quarterly Account & Retainer Strategy Review`,
        priority: 'high',
        status: 'Scheduled',
        payload: {
          eventType: 'Milestone Review',
          dateIso: inThreeDays,
          startTime: '16:00',
          endTime: '17:00',
          durationMinutes: 60,
          locationOrLink: 'Executive Boardroom A / Hybrid Link',
          attendees: ['Ananya Deshmukh', 'Meera Nair', 'Vikramaditya Rao'],
          assignedEmployeeId: 'EMP-101',
          assignedEmployeeName: 'Ananya Deshmukh',
          assignedEmployeeEmail: 'ananya@workspace.in',
          customerRecordId: '',
          customerCode: 'CUST-1002',
          customerName: `Horizon ${v.label} Partners`,
          contactEmail: 'meera@horizonpartners.in',
          projectRecordId: '',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          linkedModule: 'crm',
          linkedRecordId: '',
          linkedRecordCode: 'CUST-1002',
          reminderMinutesBefore: 60,
          reminderNotified: false,
          notes: 'Review quarterly KPIs, renewal expansion scope, and upcoming delivery schedule.',
          outcomeSummary: '',
        },
      },
    ];

    for (const evt of sampleEvents) {
      if (!existingCodes.has(evt.code)) {
        const evtId = generateSafeId('evt');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', evtId),
          buildRawRecordDoc(ctx, evtId, {
            module: 'calendar_event',
            code: evt.code,
            title: evt.title,
            subtitle: `${evt.payload.startTime}–${evt.payload.endTime} (${evt.payload.durationMinutes}m) · ${evt.payload.locationOrLink}`,
            status: evt.status,
            category: evt.payload.eventType,
            priority: evt.priority,
            amount: evt.payload.durationMinutes,
            taxAmount: evt.payload.attendees.length,
            quantity: evt.payload.durationMinutes,
            minThreshold: evt.payload.reminderMinutesBefore,
            balance: 0,
            partyName: evt.payload.assignedEmployeeName,
            partyEmail: evt.payload.contactEmail,
            referenceCode: evt.payload.linkedRecordCode,
            dateIso: evt.payload.dateIso,
            notes: serializeCalendarEventPayload(evt.payload),
          })
        );
        createdCount += 1;
      }
    }

    // 2. Sample Reusable Business Activities (Calls, Follow-Ups, Tasks, Reminders, Overdue SLA Check)
    const sampleActivities: {
      code: string;
      title: string;
      priority: string;
      status: BusinessActivityStatus;
      payload: BusinessActivityStructuredPayload;
    }[] = [
      {
        code: 'ACT-2026-201',
        title: `Overdue Commercial Follow-Up Call — QT-2026-101 Sign-Off`,
        priority: 'critical',
        status: 'Overdue',
        payload: {
          activityType: 'Call',
          dueDateIso: yesterday,
          dueTime: '15:00',
          durationMinutes: 25,
          locationOrLink: 'Direct Phone: +91 98201 44100',
          attendees: ['Ananya Deshmukh', 'Vikramaditya Rao'],
          assignedEmployeeName: 'Ananya Deshmukh',
          assignedEmployeeEmail: 'ananya@workspace.in',
          customerCode: 'CUST-1001',
          customerName: `${v.label} Flagship Client Alpha`,
          contactEmail: 'v.rao@alpha-enterprise.in',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          salesCode: 'QT-2026-101',
          ticketCode: '',
          linkedModule: 'sales_pos',
          linkedRecordId: '',
          linkedRecordCode: 'QT-2026-101',
          linkedRecordTitle: `${v.terminology.orderEntity} Proposal — Flagship Client Alpha`,
          reminderMinutesBefore: 15,
          reminderNotified: true,
          notes: 'Confirm purchase order release against quotation QT-2026-101 and verify GST billing details.',
          outcomeLog: '',
          completedAtIso: '',
        },
      },
      {
        code: 'ACT-2026-202',
        title: `Priority P1 Helpdesk SLA Check-In — TKT-2026-101`,
        priority: 'high',
        status: 'In Progress',
        payload: {
          activityType: 'SLA Check-In',
          dueDateIso: today,
          dueTime: '12:30',
          durationMinutes: 20,
          locationOrLink: 'Helpdesk Bridge · meet.nexvora.app/sla-bridge',
          attendees: ['Ananya Deshmukh', 'Vikramaditya Rao'],
          assignedEmployeeName: 'Ananya Deshmukh',
          assignedEmployeeEmail: 'ananya@workspace.in',
          customerCode: 'CUST-1001',
          customerName: `${v.label} Flagship Client Alpha`,
          contactEmail: 'v.rao@alpha-enterprise.in',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          salesCode: '',
          ticketCode: 'TKT-2026-101',
          linkedModule: 'documents_helpdesk',
          linkedRecordId: '',
          linkedRecordCode: 'TKT-2026-101',
          linkedRecordTitle: `Priority SLA Inquiry — ${v.terminology.orderEntity} Schedule`,
          reminderMinutesBefore: 15,
          reminderNotified: true,
          notes: 'Share resolution verification update before 12h P1 SLA threshold.',
          outcomeLog: '',
          completedAtIso: '',
        },
      },
      {
        code: 'ACT-2026-203',
        title: `Vendor Lead-Time & Restock Reminder — PO-2026-401`,
        priority: 'medium',
        status: 'Planned',
        payload: {
          activityType: 'Reminder',
          dueDateIso: tomorrow,
          dueTime: '09:30',
          durationMinutes: 15,
          locationOrLink: 'Procurement Desk / Warehouse WH-MAIN',
          attendees: ['Rohan Kulkarni', 'Suresh Menon'],
          assignedEmployeeName: 'Rohan Kulkarni',
          assignedEmployeeEmail: 'rohan@workspace.in',
          customerCode: 'VND-5001',
          customerName: 'Apex Industrial & Supply Co.',
          contactEmail: 'billing@apexsupply.in',
          projectCode: '',
          projectTitle: '',
          salesCode: 'PO-2026-401',
          ticketCode: '',
          linkedModule: 'inventory',
          linkedRecordId: '',
          linkedRecordCode: 'PO-2026-401',
          linkedRecordTitle: `Replenishment PO — ${v.label} Precision Unit B`,
          reminderMinutesBefore: 30,
          reminderNotified: false,
          notes: 'Verify dispatch docket from Apex Industrial for low-stock SKU-3002.',
          outcomeLog: '',
          completedAtIso: '',
        },
      },
      {
        code: 'ACT-2026-200',
        title: `Completed Onboarding Discovery Call — Horizon ${v.label} Partners`,
        priority: 'medium',
        status: 'Completed',
        payload: {
          activityType: 'Follow-Up',
          dueDateIso: yesterday,
          dueTime: '11:00',
          durationMinutes: 40,
          locationOrLink: 'meet.nexvora.app/horizon-kickoff',
          attendees: ['Ananya Deshmukh', 'Meera Nair'],
          assignedEmployeeName: 'Ananya Deshmukh',
          assignedEmployeeEmail: 'ananya@workspace.in',
          customerCode: 'CUST-1002',
          customerName: `Horizon ${v.label} Partners`,
          contactEmail: 'meera@horizonpartners.in',
          projectCode: 'PRJ-2026-01',
          projectTitle: `${v.terminology.operationsEntity} Modernization Rollout`,
          salesCode: 'INV-2026-101',
          ticketCode: '',
          linkedModule: 'crm',
          linkedRecordId: '',
          linkedRecordCode: 'CUST-1002',
          linkedRecordTitle: `Horizon ${v.label} Partners`,
          reminderMinutesBefore: 30,
          reminderNotified: true,
          notes: 'Completed requirements gathering and confirmed phase-2 rollout.',
          outcomeLog: 'Client approved milestone schedule and settled invoice INV-2026-101.',
          completedAtIso: yesterday,
        },
      },
    ];

    for (const act of sampleActivities) {
      if (!existingCodes.has(act.code)) {
        const actId = generateSafeId('act');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', actId),
          buildRawRecordDoc(ctx, actId, {
            module: 'business_activity',
            code: act.code,
            title: act.title,
            subtitle: `${act.payload.activityType} · ${getLinkedModuleLabel(act.payload.linkedModule)} (${act.payload.linkedRecordCode})`,
            status: act.status,
            category: act.payload.activityType,
            priority: act.priority,
            amount: act.payload.durationMinutes,
            taxAmount: act.payload.attendees.length,
            quantity: act.payload.durationMinutes,
            minThreshold: act.payload.reminderMinutesBefore,
            balance: 0,
            partyName: act.payload.assignedEmployeeName,
            partyEmail: act.payload.contactEmail,
            referenceCode: act.payload.linkedRecordCode,
            dateIso: act.payload.dueDateIso,
            notes: serializeBusinessActivityPayload(act.payload),
          })
        );
        createdCount += 1;
      }
    }

    // 3. Seed Reminder Notification
    if (!existingCodes.has('REM-2026-101')) {
      const ntfId = generateSafeId('ntf');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', ntfId),
        buildRawRecordDoc(ctx, ntfId, {
          module: 'notification',
          code: 'REM-2026-101',
          title: `Overdue Follow-Up Alert: QT-2026-101 Commercial Sign-Off`,
          subtitle: `Assigned: Ananya Deshmukh · Client: ${v.label} Flagship Client Alpha`,
          status: 'Unread',
          category: 'Overdue Escalation',
          priority: 'critical',
          amount: 25,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: 'Ananya Deshmukh',
          partyEmail: 'v.rao@alpha-enterprise.in',
          referenceCode: 'ACT-2026-201',
          dateIso: today,
          notes: 'Activity ACT-2026-201 is past due. Follow up with Vikramaditya Rao on quotation QT-2026-101.',
        })
      );
      createdCount += 1;
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'calendar.sample_data_seeded',
      targetType: 'Workspace',
      targetId: ctx.workspaceId,
      summary: `Seeded ${createdCount} ${v.label} Calendar Events, reusable Business Activities, and Reminder Notifications.`,
      severity: 'info',
    });

    return createdCount;
  });
}
