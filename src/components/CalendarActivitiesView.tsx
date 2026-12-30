import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Briefcase,
  Calendar as CalendarIcon,
  Check,
  Clock,
  Database,
  ExternalLink,
  Filter,
  History,
  Link2,
  Lock,
  MapPin,
  Phone,
  Plus,
  Search,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import {
  acknowledgeReminderNotification,
  addDaysIso,
  buildUnifiedCalendarAndActivityFeed,
  computeEndTime,
  createBusinessActivity,
  createCalendarEvent,
  emitActivityReminderNotification,
  getLinkedModuleLabel,
  seedCalendarAndActivitiesSampleData,
  type UnifiedCalendarItem,
  updateBusinessActivity,
  updateCalendarEvent,
} from '../services/calendarActivityService';
import type {
  ActivityLinkedModule,
  BusinessActivityType,
  CalendarEventType,
  CalendarScopeMode,
  CalendarViewMode,
  NavigationSectionId,
} from '../types/domain';
import {
  EmptyStatePanel,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
} from './ui/DesignSystem';

interface CalendarActivitiesViewProps {
  onNavigate?: (section: NavigationSectionId) => void;
}

type MainSectionTab =
  | 'calendar'
  | 'reusable_activities'
  | 'timeline_reminders';

const EVENT_TYPES: CalendarEventType[] = [
  'Meeting',
  'Call',
  'Demo / Presentation',
  'Site Visit / Inspection',
  'Internal Sync',
  'Milestone Review',
  'Deadline',
  'Reminder',
];

const ACTIVITY_TYPES: BusinessActivityType[] = [
  'Call',
  'Meeting',
  'Follow-Up',
  'Task',
  'Reminder',
  'Site / Floor Check',
  'SLA Check-In',
];

const LINKED_MODULES: { id: ActivityLinkedModule; label: string }[] = [
  { id: 'crm', label: 'Customers & CRM' },
  { id: 'sales_pos', label: 'Sales, Quotes & POS' },
  { id: 'hr_projects', label: 'Projects, Tasks & Employees' },
  { id: 'documents_helpdesk', label: 'Helpdesk SLA & Vault' },
  { id: 'manufacturing', label: 'Manufacturing & Shop Floor' },
  { id: 'inventory', label: 'Inventory & Procurement' },
];

export const CalendarActivitiesView: React.FC<CalendarActivitiesViewProps> = ({
  onNavigate,
}) => {
  const {
    activeWorkspace,
    businessConfig,
    records,
    members,
    auditLogs,
    securityContext,
    effectiveRole,
    user,
    notify,
    notifyError,
  } = useTenant();

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // View & Navigation Controls
  const [sectionTab, setSectionTab] = useState<MainSectionTab>('calendar');
  const [calendarMode, setCalendarMode] = useState<CalendarViewMode>('month');
  const [scopeMode, setScopeMode] = useState<CalendarScopeMode>('team');
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [personalEmployeeFilter, setPersonalEmployeeFilter] = useState<string>('Ananya Deshmukh');

  // Search & Filter Controls
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');

  // Action states
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Modals
  const [showCreateEventModal, setShowCreateEventModal] = useState(false);
  const [showCreateActivityModal, setShowCreateActivityModal] = useState(false);
  const [completingItem, setCompletingItem] = useState<UnifiedCalendarItem | null>(null);
  const [completionOutcomeNote, setCompletionOutcomeNote] = useState<string>('');

  // Create Calendar Event Form State
  const [evtTitle, setEvtTitle] = useState<string>('');
  const [evtType, setEvtType] = useState<CalendarEventType>('Meeting');
  const [evtDate, setEvtDate] = useState<string>(todayIso);
  const [evtStartTime, setEvtStartTime] = useState<string>('10:30');
  const [evtDuration, setEvtDuration] = useState<string>('45');
  const [evtLocation, setEvtLocation] = useState<string>('meet.nexvora.app/strategy-room');
  const [evtAttendeesInput, setEvtAttendeesInput] = useState<string>(
    'Ananya Deshmukh, Vikramaditya Rao'
  );
  const [evtAssignee, setEvtAssignee] = useState<string>('Ananya Deshmukh');
  const [evtCustomerCode, setEvtCustomerCode] = useState<string>('');
  const [evtProjectCode, setEvtProjectCode] = useState<string>('');
  const [evtPriority, setEvtPriority] = useState<string>('high');
  const [evtReminderMins, setEvtReminderMins] = useState<string>('30');
  const [evtCreateNotification, setEvtCreateNotification] = useState<boolean>(true);
  const [evtNotes, setEvtNotes] = useState<string>('');
  const [submittingEvent, setSubmittingEvent] = useState(false);

  // Create Business Activity Form State
  const [actTitle, setActTitle] = useState<string>('');
  const [actType, setActType] = useState<BusinessActivityType>('Follow-Up');
  const [actDueDate, setActDueDate] = useState<string>(todayIso);
  const [actDueTime, setActDueTime] = useState<string>('14:00');
  const [actDuration, setActDuration] = useState<string>('30');
  const [actLocation, setActLocation] = useState<string>('Direct Phone / Video Call');
  const [actAttendeesInput, setActAttendeesInput] = useState<string>('Ananya Deshmukh');
  const [actAssignee, setActAssignee] = useState<string>('Ananya Deshmukh');
  const [actLinkedModule, setActLinkedModule] = useState<ActivityLinkedModule>('crm');
  const [actLinkedRecordCode, setActLinkedRecordCode] = useState<string>('');
  const [actCustomerCode, setActCustomerCode] = useState<string>('');
  const [actProjectCode, setActProjectCode] = useState<string>('');
  const [actPriority, setActPriority] = useState<string>('high');
  const [actReminderMins, setActReminderMins] = useState<string>('30');
  const [actCreateNotification, setActCreateNotification] = useState<boolean>(true);
  const [actNotes, setActNotes] = useState<string>('');
  const [submittingActivity, setSubmittingActivity] = useState(false);

  // Derived entity lists for linking
  const customersAndLeads = useMemo(
    () => records.filter((r) => r.module === 'customer' || r.module === 'lead'),
    [records]
  );
  const projects = useMemo(
    () => records.filter((r) => r.module === 'project'),
    [records]
  );
  const employees = useMemo(
    () => records.filter((r) => r.module === 'employee'),
    [records]
  );
  const salesRecords = useMemo(
    () =>
      records.filter(
        (r) =>
          r.module === 'quotation' ||
          r.module === 'sales_order' ||
          r.module === 'invoice'
      ),
    [records]
  );
  const helpdeskTickets = useMemo(
    () => records.filter((r) => r.module === 'support_ticket'),
    [records]
  );
  const reminderNotifications = useMemo(
    () => records.filter((r) => r.module === 'notification'),
    [records]
  );

  const employeeOptions = useMemo(() => {
    const names = new Set<string>();
    for (const emp of employees) {
      if (emp.title) names.add(emp.title);
    }
    for (const mem of members) {
      if (mem.displayName) names.add(mem.displayName);
    }
    if (user?.displayName) names.add(user.displayName);
    names.add('Ananya Deshmukh');
    names.add('Rohan Kulkarni');
    names.add('Vikramaditya Sethi');
    return Array.from(names);
  }, [employees, members, user?.displayName]);

  // Unified Feed (Native Calendar Events + Business Activities + Auto-Surfaced CRM/Project/Helpdesk/Sales items)
  const unifiedFeed = useMemo(
    () => buildUnifiedCalendarAndActivityFeed(records, todayIso),
    [records, todayIso]
  );

  // Apply Personal vs Team scope + Search + Filters
  const filteredFeed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedFeed.filter((item) => {
      // Personal vs Team Scope
      if (scopeMode === 'personal') {
        const targetPerson = personalEmployeeFilter.toLowerCase();
        const isAssigned = item.assignedEmployeeName.toLowerCase().includes(targetPerson);
        const isAttendee = item.attendees.some((a) => a.toLowerCase().includes(targetPerson));
        if (!isAssigned && !isAttendee) return false;
      }

      // Source Filter
      if (sourceFilter === 'CALENDAR_EVENTS' && item.sourceKind !== 'calendar_event') {
        return false;
      }
      if (sourceFilter === 'BUSINESS_ACTIVITIES' && item.sourceKind !== 'business_activity') {
        return false;
      }
      if (sourceFilter === 'SURFACED_ERP' && !item.isSurfacedNonDuplicated) {
        return false;
      }
      if (sourceFilter === 'OVERDUE_ONLY' && !item.isOverdue) {
        return false;
      }
      if (
        sourceFilter === 'UPCOMING_7D' &&
        (!item.isUpcoming || item.daysFromToday < 0 || item.daysFromToday > 7)
      ) {
        return false;
      }

      // Type Filter
      if (
        typeFilter !== 'ALL' &&
        item.typeLabel.toLowerCase() !== typeFilter.toLowerCase()
      ) {
        return false;
      }

      // Linked Module Filter
      if (moduleFilter !== 'ALL' && item.linkedModule !== moduleFilter) {
        return false;
      }

      // Search Query
      if (q) {
        const hay = [
          item.code,
          item.title,
          item.typeLabel,
          item.locationOrLink,
          item.assignedEmployeeName,
          item.customerName,
          item.customerCode,
          item.projectTitle,
          item.projectCode,
          item.linkedRecordCode,
          item.notes,
          ...item.attendees,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    unifiedFeed,
    scopeMode,
    personalEmployeeFilter,
    sourceFilter,
    typeFilter,
    moduleFilter,
    searchQuery,
  ]);

  // Dashboard KPI Summary for Calendar & Activities
  const kpis = useMemo(() => {
    const todayItems = unifiedFeed.filter((i) => i.isToday && !i.isCancelled);
    const todayMinutes = todayItems.reduce((acc, i) => acc + i.durationMinutes, 0);
    const upcoming7d = unifiedFeed.filter(
      (i) => i.isUpcoming && i.daysFromToday >= 0 && i.daysFromToday <= 7
    );
    const overdueItems = unifiedFeed.filter((i) => i.isOverdue);
    const surfacedItems = unifiedFeed.filter((i) => i.isSurfacedNonDuplicated && !i.isCompleted);
    const completedItems = unifiedFeed.filter((i) => i.isCompleted);
    const unreadNotifications = reminderNotifications.filter(
      (n) => n.status !== 'Acknowledged' && n.status !== 'Read'
    );

    return {
      todayCount: todayItems.length,
      todayHours: Math.round((todayMinutes / 60) * 10) / 10,
      upcoming7dCount: upcoming7d.length,
      overdueCount: overdueItems.length,
      surfacedCount: surfacedItems.length,
      completedCount: completedItems.length,
      unreadRemindersCount: unreadNotifications.length,
      overdueItems,
      upcomingItems: upcoming7d.slice(0, 6),
    };
  }, [unifiedFeed, reminderNotifications]);

  // Date helpers for Month / Week / Day views
  const monthGridDays = useMemo(() => {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(selectedDateIso)
      ? new Date(`${selectedDateIso}T00:00:00`)
      : new Date();
    const year = base.getFullYear();
    const month = base.getMonth();

    const firstOfMonth = new Date(year, month, 1);
    const lastOfMonth = new Date(year, month + 1, 0);

    // Monday-based week start (0 = Mon ... 6 = Sun)
    const startWeekday = (firstOfMonth.getDay() + 6) % 7;
    const totalDaysInMonth = lastOfMonth.getDate();

    const cells: {
      dateIso: string;
      dayNumber: number;
      inCurrentMonth: boolean;
      isToday: boolean;
      isSelected: boolean;
      items: UnifiedCalendarItem[];
    }[] = [];

    // Leading days from previous month
    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({
        dateIso: iso,
        dayNumber: d.getDate(),
        inCurrentMonth: false,
        isToday: iso === todayIso,
        isSelected: iso === selectedDateIso,
        items: filteredFeed.filter((item) => item.dateIso === iso),
      });
    }

    // Current month days
    for (let day = 1; day <= totalDaysInMonth; day++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({
        dateIso: iso,
        dayNumber: day,
        inCurrentMonth: true,
        isToday: iso === todayIso,
        isSelected: iso === selectedDateIso,
        items: filteredFeed.filter((item) => item.dateIso === iso),
      });
    }

    // Trailing days to complete 35 or 42 grid
    const totalSlots = cells.length <= 35 ? 35 : 42;
    let nextMonthDay = 1;
    while (cells.length < totalSlots) {
      const d = new Date(year, month + 1, nextMonthDay++);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({
        dateIso: iso,
        dayNumber: d.getDate(),
        inCurrentMonth: false,
        isToday: iso === todayIso,
        isSelected: iso === selectedDateIso,
        items: filteredFeed.filter((item) => item.dateIso === iso),
      });
    }

    return {
      monthLabel: firstOfMonth.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      }),
      cells,
    };
  }, [selectedDateIso, todayIso, filteredFeed]);

  const weekViewDays = useMemo(() => {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(selectedDateIso)
      ? new Date(`${selectedDateIso}T00:00:00`)
      : new Date();
    const weekdayOffset = (base.getDay() + 6) % 7; // Monday = 0
    const monday = new Date(base);
    monday.setDate(base.getDate() - weekdayOffset);

    const days: {
      dateIso: string;
      weekdayShort: string;
      dayMonthLabel: string;
      isToday: boolean;
      isSelected: boolean;
      totalMinutes: number;
      items: UnifiedCalendarItem[];
    }[] = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const dayItems = filteredFeed.filter((item) => item.dateIso === iso);
      const totalMinutes = dayItems.reduce((acc, it) => acc + it.durationMinutes, 0);
      days.push({
        dateIso: iso,
        weekdayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayMonthLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        isToday: iso === todayIso,
        isSelected: iso === selectedDateIso,
        totalMinutes,
        items: dayItems,
      });
    }

    return days;
  }, [selectedDateIso, todayIso, filteredFeed]);

  const dayViewItems = useMemo(
    () => filteredFeed.filter((item) => item.dateIso === selectedDateIso),
    [filteredFeed, selectedDateIso]
  );

  // Dynamic linked entity options when creating a Business Activity
  const linkedModuleEntities = useMemo(() => {
    switch (actLinkedModule) {
      case 'crm':
        return customersAndLeads.map((r) => ({
          code: r.code,
          label: `${r.code} — ${r.title} (${r.partyName || r.status})`,
          title: r.title,
        }));
      case 'sales_pos':
        return salesRecords.map((r) => ({
          code: r.code,
          label: `${r.code} — ${r.title} (${r.status})`,
          title: r.title,
        }));
      case 'hr_projects':
        return [...projects, ...employees].map((r) => ({
          code: r.code,
          label: `${r.code} — ${r.title} (${r.module.toUpperCase()})`,
          title: r.title,
        }));
      case 'documents_helpdesk':
        return helpdeskTickets.map((r) => ({
          code: r.code,
          label: `${r.code} — ${r.title} (${r.status})`,
          title: r.title,
        }));
      case 'manufacturing':
        return records
          .filter((r) => r.module === 'production_order' || r.module === 'bom')
          .map((r) => ({
            code: r.code,
            label: `${r.code} — ${r.title} (${r.status})`,
            title: r.title,
          }));
      case 'inventory':
        return records
          .filter((r) => r.module === 'product' || r.module === 'purchase_order')
          .map((r) => ({
            code: r.code,
            label: `${r.code} — ${r.title} (${r.status})`,
            title: r.title,
          }));
      default:
        return [];
    }
  }, [actLinkedModule, customersAndLeads, salesRecords, projects, employees, helpdeskTickets, records]);

  const nativeEventsAndActivitiesCount = useMemo(
    () =>
      records.filter(
        (r) => r.module === 'calendar_event' || r.module === 'business_activity'
      ).length,
    [records]
  );

  if (!activeWorkspace || !securityContext) return null;

  const t = businessConfig.terminology;
  const canWrite =
    hasPermission(effectiveRole, 'module:write') && !securityContext.isReadOnly;

  const shiftSelectedDate = (direction: -1 | 1) => {
    if (calendarMode === 'month') {
      const d = new Date(`${selectedDateIso}T00:00:00`);
      d.setMonth(d.getMonth() + direction);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      setSelectedDateIso(iso);
    } else if (calendarMode === 'week') {
      setSelectedDateIso(addDaysIso(selectedDateIso, direction * 7));
    } else {
      setSelectedDateIso(addDaysIso(selectedDateIso, direction));
    }
  };

  const handleSeedCalendarData = async () => {
    setSeeding(true);
    try {
      const count = await seedCalendarAndActivitiesSampleData(
        securityContext,
        activeWorkspace.businessType,
        records
      );
      notify(
        'info',
        'Calendar & Activities Seeded',
        `Populated ${count} ${businessConfig.label} calendar events, cross-module activities, and reminders.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingEvent(true);
    try {
      const matchedCustomer = customersAndLeads.find((c) => c.code === evtCustomerCode);
      const matchedProject = projects.find((p) => p.code === evtProjectCode);
      const attendeesList = evtAttendeesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await createCalendarEvent(securityContext, {
        title: evtTitle,
        eventType: evtType,
        dateIso: evtDate,
        startTime: evtStartTime,
        durationMinutes: Math.max(15, Number(evtDuration) || 45),
        locationOrLink: evtLocation,
        attendees: attendeesList,
        assignedEmployeeName: evtAssignee,
        customerCode: matchedCustomer?.code || evtCustomerCode,
        customerName: matchedCustomer?.title || matchedCustomer?.partyName || '',
        contactEmail: matchedCustomer?.partyEmail || '',
        projectCode: matchedProject?.code || evtProjectCode,
        projectTitle: matchedProject?.title || '',
        priority: evtPriority,
        reminderMinutesBefore: Number(evtReminderMins) || 30,
        notes: evtNotes,
        createReminderNotification: evtCreateNotification,
      });

      setShowCreateEventModal(false);
      setEvtTitle('');
      setEvtNotes('');
      setSelectedDateIso(evtDate);
      notify(
        'info',
        'Calendar Event Scheduled',
        `Scheduled "${evtTitle}" on ${evtDate} at ${evtStartTime}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmittingEvent(false);
    }
  };

  const handleCreateActivitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingActivity(true);
    try {
      const matchedCust = customersAndLeads.find((c) => c.code === actCustomerCode);
      const matchedProj = projects.find((p) => p.code === actProjectCode);
      const matchedEntity = linkedModuleEntities.find((e) => e.code === actLinkedRecordCode);
      const attendeesList = actAttendeesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await createBusinessActivity(securityContext, {
        title: actTitle,
        activityType: actType,
        dueDateIso: actDueDate,
        dueTime: actDueTime,
        durationMinutes: Math.max(10, Number(actDuration) || 30),
        locationOrLink: actLocation,
        attendees: attendeesList,
        assignedEmployeeName: actAssignee,
        linkedModule: actLinkedModule,
        linkedRecordCode: actLinkedRecordCode || matchedCust?.code || matchedProj?.code || '',
        linkedRecordTitle: matchedEntity?.title || '',
        customerCode: matchedCust?.code || actCustomerCode,
        customerName: matchedCust?.title || matchedCust?.partyName || '',
        contactEmail: matchedCust?.partyEmail || '',
        projectCode: matchedProj?.code || actProjectCode,
        projectTitle: matchedProj?.title || '',
        priority: actPriority,
        reminderMinutesBefore: Number(actReminderMins) || 30,
        notes: actNotes,
        createReminderNotification: actCreateNotification,
      });

      setShowCreateActivityModal(false);
      setActTitle('');
      setActNotes('');
      notify(
        'info',
        'Business Activity Created',
        `Logged ${actType} activity linked to ${getLinkedModuleLabel(actLinkedModule)}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmittingActivity(false);
    }
  };

  const handleQuickCompleteItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingItem) return;
    setBusyId(completingItem.id);
    try {
      if (completingItem.sourceKind === 'calendar_event') {
        await updateCalendarEvent(securityContext, completingItem.rawRecord, {
          status: 'Completed',
          outcomeSummary:
            completionOutcomeNote || 'Meeting completed and action items recorded.',
        });
      } else if (completingItem.sourceKind === 'business_activity') {
        await updateBusinessActivity(securityContext, completingItem.rawRecord, {
          status: 'Completed',
          outcomeLog:
            completionOutcomeNote || 'Activity completed and verified with counterparty.',
        });
      }
      notify(
        'info',
        `Completed ${completingItem.code}`,
        `Marked "${completingItem.title}" as Completed and logged outcome.`
      );
      setCompletingItem(null);
      setCompletionOutcomeNote('');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleReschedulePlusOneDay = async (item: UnifiedCalendarItem) => {
    setBusyId(item.id);
    try {
      const nextDate = addDaysIso(item.dateIso < todayIso ? todayIso : item.dateIso, 1);
      if (item.sourceKind === 'calendar_event') {
        await updateCalendarEvent(securityContext, item.rawRecord, {
          status: 'Scheduled',
          dateIso: nextDate,
        });
      } else if (item.sourceKind === 'business_activity') {
        await updateBusinessActivity(securityContext, item.rawRecord, {
          status: 'Planned',
          dueDateIso: nextDate,
        });
      }
      notify(
        'info',
        `Rescheduled ${item.code}`,
        `Moved "${item.title}" to ${nextDate}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendReminderAlert = async (item: UnifiedCalendarItem) => {
    setBusyId(item.id);
    try {
      await emitActivityReminderNotification(securityContext, item);
      notify(
        'info',
        `Reminder Sent (${item.code})`,
        `Dispatched notification alert for "${item.title}" to ${item.assignedEmployeeName}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleAcknowledgeNotification = async (ntfRecord: (typeof reminderNotifications)[0]) => {
    setBusyId(ntfRecord.recordId);
    try {
      await acknowledgeReminderNotification(securityContext, ntfRecord);
      notify(
        'info',
        `Acknowledged ${ntfRecord.code}`,
        'Notification marked as acknowledged.'
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Safe Read-Only Expiration Lock Banner */}
      {securityContext.isReadOnly && (
        <div className="border border-amber-500/40 bg-amber-950/20 rounded-lg p-4 flex items-center justify-between gap-4 text-xs text-amber-200">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Safe Read-Only Mode Active ({activeWorkspace.subscriptionStatus.toUpperCase()}):
              Calendar schedules, surfaced deadlines, and activity timelines remain accessible in
              read-only mode while mutations are locked.
            </span>
          </div>
        </div>
      )}

      {/* Module Header */}
      <PageHeader
        badge={`${businessConfig.label} · ${t.calendarSectionLabel} · Operational Sync`}
        title={t.calendarSectionLabel}
        description={`Coordinate ${t.eventEntity} and reusable ${t.activityEntity} across Customers/CRM, Sales, Projects, Employees, and Helpdesk with personal & team views, overdue SLA alerts, and activity timelines.`}
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <>
            {nativeEventsAndActivitiesCount === 0 && (
              <button
                type="button"
                disabled={!canWrite || seeding}
                onClick={() => void handleSeedCalendarData()}
                className="px-3.5 py-2 text-xs font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/10 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {seeding
                    ? 'Seeding Schedule...'
                    : `Seed ${businessConfig.label} Calendar & Activities`}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => {
                if (customersAndLeads[0]) setActCustomerCode(customersAndLeads[0].code);
                if (projects[0]) setActProjectCode(projects[0].code);
                setActAssignee(employeeOptions[0] || 'Ananya Deshmukh');
                setShowCreateActivityModal(true);
              }}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>New Reusable Activity</span>
            </button>

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => {
                setEvtDate(selectedDateIso);
                if (customersAndLeads[0]) setEvtCustomerCode(customersAndLeads[0].code);
                if (projects[0]) setEvtProjectCode(projects[0].code);
                setEvtAssignee(employeeOptions[0] || 'Ananya Deshmukh');
                setShowCreateEventModal(true);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>Schedule Calendar Event</span>
            </button>
          </>
        }
      />

      {/* 6-Card Calendar & Business Activities KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <button
          type="button"
          onClick={() => {
            setSectionTab('calendar');
            setCalendarMode('day');
            setSelectedDateIso(todayIso);
          }}
          className="text-left border border-slate-800/90 border-t-2 border-t-slate-700/80 hover:border-slate-700 bg-slate-900/50 rounded-lg p-4 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Today's Schedule
          </div>
          <div className="text-xl font-bold text-white font-mono tabular-nums">
            {kpis.todayCount} Items
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {kpis.todayHours}h Booked Today
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('UPCOMING_7D');
            setSectionTab('reusable_activities');
          }}
          className="text-left border border-slate-800/90 border-t-2 border-t-sky-500/60 hover:border-slate-700 bg-slate-900/50 rounded-lg p-4 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Upcoming (Next 7d)
          </div>
          <div className="text-xl font-bold text-sky-400 font-mono tabular-nums">
            {kpis.upcoming7dCount} Upcoming
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            Events & Deadlines
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('OVERDUE_ONLY');
            setSectionTab('reusable_activities');
          }}
          className={`text-left border border-slate-800/90 border-t-2 ${
            kpis.overdueCount > 0 ? 'border-t-rose-500/60' : 'border-t-emerald-500/60'
          } hover:border-slate-700 bg-slate-900/50 rounded-lg p-4 space-y-1.5 cursor-pointer transition-colors`}
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Overdue Indicators
          </div>
          <div
            className={`text-xl font-bold font-mono tabular-nums ${
              kpis.overdueCount > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {kpis.overdueCount} Overdue
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {kpis.overdueCount > 0 ? 'Requires immediate follow-up' : 'Zero overdue items'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('SURFACED_ERP');
            setSectionTab('reusable_activities');
          }}
          className="text-left border border-slate-800/90 border-t-2 border-t-amber-500/60 hover:border-slate-700 bg-slate-900/50 rounded-lg p-4 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Auto-Surfaced ERP
          </div>
          <div className="text-xl font-bold text-amber-400 font-mono tabular-nums">
            {kpis.surfacedCount} Live Links
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            CRM · Projects · SLA
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('ALL');
            setSectionTab('reusable_activities');
          }}
          className="text-left border border-slate-800/90 border-t-2 border-t-emerald-500/60 hover:border-slate-700 bg-slate-900/50 rounded-lg p-4 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Completed Activities
          </div>
          <div className="text-xl font-bold text-emerald-400 font-mono tabular-nums">
            {kpis.completedCount} Done
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            Logged with outcomes
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSectionTab('timeline_reminders')}
          className="text-left border border-slate-800/90 border-t-2 border-t-slate-700/80 hover:border-slate-700 bg-slate-900/50 rounded-lg p-4 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Reminders & Alerts
          </div>
          <div className="text-xl font-bold text-white font-mono tabular-nums">
            {kpis.unreadRemindersCount} Active
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {reminderNotifications.length} Total Alerts
          </div>
        </button>
      </section>

      {/* Overdue & Upcoming Priority Strip */}
      {kpis.overdueCount > 0 && (
        <section className="border border-rose-500/40 bg-rose-950/20 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-bold text-rose-200 font-mono uppercase">
                Overdue Activity & Deadline Indicator ({kpis.overdueCount} Item
                {kpis.overdueCount === 1 ? '' : 's'} Past Due)
              </div>
              <div className="text-xs text-rose-300/90">
                {kpis.overdueItems
                  .slice(0, 3)
                  .map(
                    (it) =>
                      `[${it.code}] ${it.title} (Due ${it.dateIso} · Assignee: ${it.assignedEmployeeName})`
                  )
                  .join('  |  ')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSourceFilter('OVERDUE_ONLY');
                setSectionTab('reusable_activities');
              }}
              className="px-3 py-1.5 text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-slate-950 rounded cursor-pointer"
            >
              Resolve Overdue Items
            </button>
          </div>
        </section>
      )}

      {/* Primary Section Tabs + Personal/Team Scope + Filters Bar */}
      <section className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Primary View Tabs */}
          <SegmentedTabs
            tabs={[
              {
                id: 'calendar' as const,
                label: 'Personal & Team Calendar',
                count: filteredFeed.length,
                icon: CalendarIcon,
              },
              {
                id: 'reusable_activities' as const,
                label: 'Reusable Activities & Surfaced Deadlines',
                count: filteredFeed.length,
                icon: Briefcase,
              },
              {
                id: 'timeline_reminders' as const,
                label: 'Notifications, Reminders & Timeline',
                count: kpis.unreadRemindersCount,
                icon: History,
              },
            ]}
            activeTab={sectionTab}
            onChange={(id) => setSectionTab(id)}
            activeTextClass={businessConfig.theme.activeTextClass}
          />

          {/* Right: Team vs Personal Scope Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-800 bg-slate-950 p-0.5">
              <button
                type="button"
                onClick={() => setScopeMode('team')}
                className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  scopeMode === 'team'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Team Calendar</span>
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('personal')}
                className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  scopeMode === 'personal'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Personal View</span>
              </button>
            </div>

            {scopeMode === 'personal' && (
              <select
                value={personalEmployeeFilter}
                onChange={(e) => setPersonalEmployeeFilter(e.target.value)}
                aria-label="Select Employee for Personal Calendar"
                className="px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-white font-mono"
              >
                {employeeOptions.map((empName) => (
                  <option key={empName} value={empName}>
                    Employee: {empName}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Search & Multi-Dimensional Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, client, project, employee, meeting link..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-white placeholder-slate-500 focus:outline-none focus:border-slate-700"
            />
          </div>

          <div className="lg:col-span-3 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by Source"
              className="w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-slate-200"
            >
              <option value="ALL">All Sources (Native + Auto-Surfaced)</option>
              <option value="CALENDAR_EVENTS">Calendar Events Only</option>
              <option value="BUSINESS_ACTIVITIES">Reusable Activities Only</option>
              <option value="SURFACED_ERP">Auto-Surfaced ERP Deadlines Only</option>
              <option value="OVERDUE_ONLY">Overdue Items Only ({kpis.overdueCount})</option>
              <option value="UPCOMING_7D">Upcoming Next 7 Days ({kpis.upcoming7dCount})</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by Activity or Event Type"
              className="w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-slate-200"
            >
              <option value="ALL">All Types</option>
              <option value="Meeting">Meeting</option>
              <option value="Call">Call</option>
              <option value="Follow-Up">Follow-Up</option>
              <option value="Demo / Presentation">Demo / Presentation</option>
              <option value="Task">Task</option>
              <option value="Reminder">Reminder</option>
              <option value="Milestone Review">Milestone Review</option>
              <option value="Site Visit / Inspection">Site Visit / Inspection</option>
              <option value="SLA Check-In">SLA Check-In</option>
            </select>
          </div>

          <div className="lg:col-span-3 flex items-center gap-2">
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label="Filter by Linked ERP Module"
              className="w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-slate-200"
            >
              <option value="ALL">All Linked Modules</option>
              {LINKED_MODULES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            {(searchQuery ||
              sourceFilter !== 'ALL' ||
              typeFilter !== 'ALL' ||
              moduleFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSourceFilter('ALL');
                  setTypeFilter('ALL');
                  setModuleFilter('ALL');
                }}
                className="px-2.5 py-1.5 text-xs font-mono text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 1: PERSONAL & TEAM CALENDAR (DAY / WEEK / MONTH MODES)        */}
      {/* ===================================================================== */}
      {sectionTab === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 9 Columns: Active Calendar Surface (Month / Week / Day) */}
          <div className="lg:col-span-9 space-y-4">
            {/* Calendar Toolbar: Date Navigation & Day/Week/Month Mode Switcher */}
            <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftSelectedDate(-1)}
                  className="p-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Previous Period"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDateIso(todayIso)}
                  className="px-3 py-1.5 text-xs font-mono bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded text-emerald-400 cursor-pointer"
                >
                  Today ({todayIso})
                </button>
                <button
                  type="button"
                  onClick={() => shiftSelectedDate(1)}
                  className="p-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Next Period"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>

                <input
                  type="date"
                  value={selectedDateIso}
                  onChange={(e) => {
                    if (e.target.value) setSelectedDateIso(e.target.value);
                  }}
                  aria-label="Select Date"
                  className="px-2.5 py-1.5 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                />

                <span className="text-sm font-bold text-white ml-1">
                  {monthGridDays.monthLabel}
                </span>
              </div>

              {/* Day / Week / Month Mode Toggle */}
              <div className="inline-flex rounded-md border border-slate-800 bg-slate-950 p-0.5 self-start sm:self-auto">
                {(['month', 'week', 'day'] as CalendarViewMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCalendarMode(mode)}
                    className={`px-3 py-1.5 rounded text-xs font-mono uppercase cursor-pointer ${
                      calendarMode === mode
                        ? 'bg-slate-800 text-white font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* MODE A: MONTH CALENDAR GRID */}
            {calendarMode === 'month' && (
              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
                <div className="grid grid-cols-7 border-b border-slate-800 bg-slate-950/80 text-center text-xs font-mono text-slate-400 py-2.5">
                  <div>MON</div>
                  <div>TUE</div>
                  <div>WED</div>
                  <div>THU</div>
                  <div>FRI</div>
                  <div>SAT</div>
                  <div>SUN</div>
                </div>

                <div className="grid grid-cols-7 divide-x divide-y divide-slate-800/70">
                  {monthGridDays.cells.map((cell) => {
                    const hasOverdue = cell.items.some((i) => i.isOverdue);
                    return (
                      <div
                        key={cell.dateIso}
                        onClick={() => setSelectedDateIso(cell.dateIso)}
                        className={`min-h-28 p-2 transition-colors cursor-pointer flex flex-col justify-between ${
                          !cell.inCurrentMonth
                            ? 'bg-slate-950/60 text-slate-600'
                            : cell.isSelected
                            ? 'bg-slate-800/50'
                            : 'bg-slate-900/20 hover:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                              cell.isToday
                                ? 'bg-emerald-500 text-slate-950 font-bold'
                                : cell.isSelected
                                ? 'bg-slate-700 text-white font-semibold'
                                : cell.inCurrentMonth
                                ? 'text-slate-300'
                                : 'text-slate-600'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>

                          <div className="flex items-center gap-1">
                            {hasOverdue && (
                              <span
                                className="w-2 h-2 rounded-full bg-rose-500"
                                title="Overdue Activity on this date"
                              />
                            )}
                            {cell.items.length > 0 && (
                              <span className="text-[10px] font-mono text-slate-400">
                                {cell.items.length}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1 mt-1.5">
                          {cell.items.slice(0, 3).map((it) => (
                            <div
                              key={it.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDateIso(cell.dateIso);
                                setCalendarMode('day');
                              }}
                              className={`px-1.5 py-1 rounded text-[11px] font-mono truncate border ${
                                it.isOverdue
                                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                                  : it.isCompleted
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                  : it.isSurfacedNonDuplicated
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                                  : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                              }`}
                              title={`${it.startTime} · ${it.title} (${it.assignedEmployeeName})`}
                            >
                              {it.startTime} {it.title}
                            </div>
                          ))}
                          {cell.items.length > 3 && (
                            <div className="text-[10px] font-mono text-slate-400 pl-1">
                              +{cell.items.length - 3} more
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* MODE B: WEEK SCHEDULE BOARD */}
            {calendarMode === 'week' && (
              <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
                {weekViewDays.map((dayCol) => (
                  <div
                    key={dayCol.dateIso}
                    className={`border rounded-lg p-3 space-y-3 flex flex-col justify-between ${
                      dayCol.isToday
                        ? 'border-emerald-500/50 bg-slate-900/60'
                        : dayCol.isSelected
                        ? 'border-slate-700 bg-slate-900/50'
                        : 'border-slate-800/80 bg-slate-900/30'
                    }`}
                  >
                    <div className="space-y-3">
                      <div
                        onClick={() => {
                          setSelectedDateIso(dayCol.dateIso);
                          setCalendarMode('day');
                        }}
                        className="border-b border-slate-800 pb-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs font-mono">
                          <span
                            className={
                              dayCol.isToday ? 'text-emerald-400 font-bold' : 'text-slate-400'
                            }
                          >
                            {dayCol.weekdayShort.toUpperCase()}
                          </span>
                          <span className="text-slate-500">
                            {Math.round((dayCol.totalMinutes / 60) * 10) / 10}h
                          </span>
                        </div>
                        <div className="text-sm font-bold text-white mt-0.5">
                          {dayCol.dayMonthLabel}
                        </div>
                      </div>

                      {dayCol.items.length === 0 ? (
                        <div className="py-6 text-center text-[11px] text-slate-500 font-mono">
                          No events
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {dayCol.items.map((item) => (
                            <div
                              key={item.id}
                              onClick={() => {
                                setSelectedDateIso(dayCol.dateIso);
                                setCalendarMode('day');
                              }}
                              className={`p-2 rounded border text-xs space-y-1 cursor-pointer ${
                                item.isOverdue
                                  ? 'border-rose-500/40 bg-rose-950/30'
                                  : item.isCompleted
                                  ? 'border-emerald-500/30 bg-emerald-950/20'
                                  : item.isSurfacedNonDuplicated
                                  ? 'border-amber-500/30 bg-amber-950/20'
                                  : 'border-slate-800 bg-slate-950/80'
                              }`}
                            >
                              <div className="flex items-center justify-between font-mono text-[11px]">
                                <span className="text-slate-300">
                                  {item.startTime} ({item.durationMinutes}m)
                                </span>
                                <span
                                  className={
                                    item.isOverdue
                                      ? 'text-rose-400 font-bold'
                                      : item.isCompleted
                                      ? 'text-emerald-400'
                                      : 'text-sky-400'
                                  }
                                >
                                  {item.typeLabel}
                                </span>
                              </div>
                              <div className="font-semibold text-white line-clamp-2">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono truncate">
                                {item.assignedEmployeeName}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() => {
                        setEvtDate(dayCol.dateIso);
                        setShowCreateEventModal(true);
                      }}
                      className="w-full py-1.5 text-[11px] font-mono text-slate-400 hover:text-white border border-slate-800 hover:border-slate-700 rounded cursor-pointer disabled:opacity-50"
                    >
                      + Add on {dayCol.dayMonthLabel}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* MODE C: DAY DETAILED AGENDA */}
            {calendarMode === 'day' && (
              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="text-xs font-mono text-slate-400">
                      DAILY CHRONOLOGICAL SCHEDULE · {scopeMode.toUpperCase()} VIEW
                    </div>
                    <h2 className="text-base font-bold text-white mt-0.5">
                      Agenda for {selectedDateIso}{' '}
                      {selectedDateIso === todayIso ? '(Today)' : ''} — {dayViewItems.length} Item
                      {dayViewItems.length === 1 ? '' : 's'}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() => {
                        setActDueDate(selectedDateIso);
                        setShowCreateActivityModal(true);
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer disabled:opacity-50"
                    >
                      + Log Activity on {selectedDateIso}
                    </button>
                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() => {
                        setEvtDate(selectedDateIso);
                        setShowCreateEventModal(true);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
                    >
                      + Event on {selectedDateIso}
                    </button>
                  </div>
                </div>

                {dayViewItems.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <CalendarIcon className="w-7 h-7 text-slate-500 mx-auto" />
                    <div className="text-sm font-medium text-white">
                      No events or activities scheduled on {selectedDateIso}
                    </div>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      Click "+ Event on {selectedDateIso}" to schedule a meeting, call, or site
                      inspection, or switch to Month view to inspect other dates.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dayViewItems.map((item) => (
                      <div
                        key={item.id}
                        className="border border-slate-800 bg-slate-950/70 rounded-lg p-4 space-y-3"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                              <span className="font-bold text-white">
                                {item.startTime} – {item.endTime} ({item.durationMinutes}m)
                              </span>
                              <span>·</span>
                              <span className="text-slate-300 font-semibold">{item.code}</span>
                              <span>·</span>
                              <span
                                className={`px-2 py-0.5 rounded border ${
                                  item.isOverdue
                                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                                    : item.isCompleted
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                    : item.isSurfacedNonDuplicated
                                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                                    : 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                                }`}
                              >
                                {item.status.toUpperCase()}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                                {item.typeLabel}
                              </span>
                              {item.isSurfacedNonDuplicated && (
                                <span className="px-2 py-0.5 rounded border border-amber-500/30 bg-amber-950/30 text-amber-300">
                                  LIVE ERP SURFACE (NO DUPLICATION)
                                </span>
                              )}
                            </div>

                            <h3 className="text-base font-semibold text-white">{item.title}</h3>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {!item.isCompleted && !item.isSurfacedNonDuplicated && (
                              <button
                                type="button"
                                disabled={!canWrite || busyId === item.id}
                                onClick={() => {
                                  setCompletingItem(item);
                                  setCompletionOutcomeNote(item.outcomeText || '');
                                }}
                                className="px-3 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Complete</span>
                              </button>
                            )}

                            {!item.isCompleted && !item.isSurfacedNonDuplicated && (
                              <button
                                type="button"
                                disabled={!canWrite || busyId === item.id}
                                onClick={() => void handleReschedulePlusOneDay(item)}
                                className="px-2.5 py-1.5 text-xs font-mono bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 rounded cursor-pointer disabled:opacity-50"
                              >
                                +1d Reschedule
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={!canWrite || busyId === item.id}
                              onClick={() => void handleSendReminderAlert(item)}
                              className="px-2.5 py-1.5 text-xs font-mono bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-800 rounded inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>{item.reminderNotified ? 'Re-Notify' : 'Notify'}</span>
                            </button>

                            {onNavigate && (
                              <button
                                type="button"
                                onClick={() => onNavigate(item.navigateSection)}
                                className="px-2.5 py-1.5 text-xs font-mono bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>{item.linkedModuleLabel}</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Metadata Grid: Location/Link, Employee, Customer, Project, Attendees */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800/80 text-xs font-mono">
                          <div className="flex items-center gap-1.5 text-slate-300 truncate">
                            {item.locationOrLink.includes('meet.') ||
                            item.locationOrLink.includes('http') ? (
                              <Video className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            ) : (
                              <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            <span className="truncate">{item.locationOrLink}</span>
                          </div>

                          <div className="text-slate-400 truncate">
                            Employee:{' '}
                            <strong className="text-slate-200">{item.assignedEmployeeName}</strong>
                          </div>

                          <div className="text-slate-400 truncate">
                            Customer/Contact:{' '}
                            <strong className="text-slate-200">
                              {item.customerName || item.customerCode || 'Internal'}
                            </strong>
                          </div>

                          <div className="text-slate-400 truncate">
                            Project / Ref:{' '}
                            <strong className="text-slate-200">
                              {item.projectCode || item.linkedRecordCode || 'General'}
                            </strong>
                          </div>
                        </div>

                        {item.attendees.length > 0 && (
                          <div className="text-xs text-slate-400 font-mono">
                            Attendees: <span className="text-slate-300">{item.attendees.join(', ')}</span>
                          </div>
                        )}

                        {item.notes && (
                          <p className="text-xs text-slate-300 bg-slate-900/60 p-2.5 rounded border border-slate-800/80">
                            {item.notes}
                          </p>
                        )}

                        {item.outcomeText && (
                          <div className="text-xs text-emerald-300 bg-emerald-950/20 p-2.5 rounded border border-emerald-500/30 font-mono">
                            Outcome Logged: {item.outcomeText}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right 3 Columns: Selected Date Inspector + Upcoming Events & Auto-Surfaced Sidebar */}
          <div className="lg:col-span-3 space-y-5">
            {/* Selected Day Quick Summary Card */}
            <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div>
                  <div className="text-xs font-mono text-slate-400">SELECTED DATE</div>
                  <div className="text-sm font-bold text-white">{selectedDateIso}</div>
                </div>
                <button
                  type="button"
                  disabled={!canWrite}
                  onClick={() => {
                    setEvtDate(selectedDateIso);
                    setShowCreateEventModal(true);
                  }}
                  className="px-2.5 py-1 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-white rounded cursor-pointer disabled:opacity-50"
                >
                  + Event
                </button>
              </div>

              {dayViewItems.length === 0 ? (
                <div className="text-xs text-slate-400 py-2">
                  No items on {selectedDateIso}. Select any day cell or click "+ Event".
                </div>
              ) : (
                <div className="space-y-2">
                  {dayViewItems.map((it) => (
                    <div
                      key={it.id}
                      className="p-2.5 rounded bg-slate-950 border border-slate-800/80 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-emerald-400">
                          {it.startTime}–{it.endTime}
                        </span>
                        <span className="text-slate-400">{it.typeLabel}</span>
                      </div>
                      <div className="font-semibold text-white">{it.title}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {it.assignedEmployeeName} · {it.locationOrLink}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upcoming Events & Surfaced Deadlines (Next 7 Days) */}
            <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4 space-y-3">
              <div className="border-b border-slate-800 pb-2.5 flex items-center justify-between">
                <div className="text-xs font-bold text-white uppercase font-mono">
                  Upcoming Events (7d)
                </div>
                <span className="text-xs font-mono text-sky-400">
                  {kpis.upcoming7dCount}
                </span>
              </div>

              {kpis.upcomingItems.length === 0 ? (
                <div className="text-xs text-slate-400 py-2">
                  No upcoming events in the next 7 days.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {kpis.upcomingItems.map((up) => (
                    <div
                      key={up.id}
                      onClick={() => {
                        setSelectedDateIso(up.dateIso);
                        setCalendarMode('day');
                      }}
                      className="p-2.5 rounded bg-slate-950/80 hover:bg-slate-900 border border-slate-800/80 text-xs space-y-1 cursor-pointer"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-sky-400">
                          {up.dateIso} · {up.startTime}
                        </span>
                        <span className="text-slate-400">{up.typeLabel}</span>
                      </div>
                      <div className="font-medium text-white line-clamp-1">{up.title}</div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                        <span>{up.assignedEmployeeName}</span>
                        <span>{up.linkedRecordCode}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 2: REUSABLE ACTIVITIES & AUTO-SURFACED CROSS-MODULE LINKS     */}
      {/* ===================================================================== */}
      {sectionTab === 'reusable_activities' && (
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Reusable Business Activities & Auto-Surfaced ERP Deadlines
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Unified view of Calls, Meetings, Follow-Ups, Tasks, and Reminders linked to CRM,
                Sales, Projects, Employees, and Helpdesk — plus live non-duplicated ERP deadlines.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => {
                  if (customersAndLeads[0]) setActCustomerCode(customersAndLeads[0].code);
                  if (projects[0]) setActProjectCode(projects[0].code);
                  setShowCreateActivityModal(true);
                }}
                className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
              >
                <Plus className="w-4 h-4" />
                <span>Create Reusable Activity</span>
              </button>
            </div>
          </div>

          {filteredFeed.length === 0 ? (
            <EmptyStatePanel
              title="No Matching Activities or Events Found"
              description="Seed sample Calendar & Activities data or create a new reusable activity linked to CRM, Sales, Projects, or Helpdesk."
              actionLabel={
                canWrite ? `Seed ${businessConfig.label} Calendar & Activities` : undefined
              }
              onAction={canWrite ? () => void handleSeedCalendarData() : undefined}
              disabled={seeding}
            />
          ) : (
            <div className="overflow-hidden border border-slate-800/80 bg-slate-900/40 rounded-lg">
              <table className="w-full text-left border-collapse text-xs table-fixed">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/80 text-slate-400 font-mono">
                    <th className="py-3 px-4 w-[110px]">Code & Type</th>
                    <th className="py-3 px-4 w-auto">Activity & Location</th>
                    <th className="py-3 px-4 w-[160px]">Schedule</th>
                    <th className="py-3 px-4 w-[180px]">Assignment</th>
                    <th className="py-3 px-4 w-[160px]">Linked ERP</th>
                    <th className="py-3 px-4 w-[100px]">Status</th>
                    <th className="py-3 px-4 w-[140px] text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                   {filteredFeed.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-900/60">
                      <td className="py-3.5 px-4 font-mono align-top truncate">
                        <div className="font-bold text-white truncate">{item.code}</div>
                        <div className="text-slate-400 mt-0.5 truncate text-[10px]">{item.typeLabel}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                          {item.isSurfacedNonDuplicated
                            ? 'Auto-Surfaced'
                            : item.sourceBadgeLabel}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top truncate">
                        <div className="font-semibold text-white truncate">{item.title}</div>
                        <div className="text-slate-400 font-mono text-[10px] mt-0.5 flex items-center gap-1 truncate">
                          <Link2 className="w-3 h-3 text-sky-400 shrink-0" />
                          <span className="truncate">{item.locationOrLink}</span>
                        </div>
                        {item.notes && (
                          <div className="text-slate-400 mt-1 line-clamp-1 text-[10px] truncate">{item.notes}</div>
                        )}
                        {item.outcomeText && (
                          <div className="text-emerald-400 font-mono text-[10px] mt-1 truncate">
                            Out: {item.outcomeText}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono align-top truncate">
                        <div
                          className={`truncate ${
                            item.isOverdue
                              ? 'text-rose-400 font-bold'
                              : item.isToday
                              ? 'text-emerald-400 font-bold'
                              : 'text-white'
                          }`}
                        >
                          {item.dateIso}
                        </div>
                        <div className="text-slate-400 mt-0.5 text-[10px] truncate">
                          {item.startTime}–{item.endTime}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top truncate">
                        <div className="font-medium text-white truncate">{item.assignedEmployeeName}</div>
                        {item.attendees.length > 0 && (
                          <div className="text-slate-400 text-[10px] font-mono mt-0.5 truncate">
                            {item.attendees.length} Attendees
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono align-top truncate">
                        <div className={`truncate ${businessConfig.theme.activeTextClass}`}>
                          {item.linkedModuleLabel}
                        </div>
                        {item.customerName && (
                          <div className="text-slate-300 mt-0.5 text-[10px] truncate">
                            {item.customerName}
                          </div>
                        )}
                        {(item.projectCode || item.linkedRecordCode) && (
                          <div className="text-slate-400 mt-0.5 text-[10px] truncate">
                            Ref: {item.projectCode || item.linkedRecordCode}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono align-top truncate">
                        <StatusBadge
                          status={item.status}
                          tone={
                            item.isOverdue
                              ? 'danger'
                              : item.isCompleted
                              ? 'success'
                              : 'info'
                          }
                        />
                      </td>

                      <td className="py-3.5 px-4 text-right align-top truncate">
                        <div className="inline-flex items-center gap-1.5">
                          {!item.isCompleted && !item.isSurfacedNonDuplicated && (
                            <button
                              type="button"
                              disabled={!canWrite || busyId === item.id}
                              onClick={() => {
                                setCompletingItem(item);
                                setCompletionOutcomeNote(item.outcomeText || '');
                              }}
                              className="px-2 py-1 text-[10px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded cursor-pointer disabled:opacity-50"
                            >
                              Done
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={!canWrite || busyId === item.id}
                            onClick={() => void handleSendReminderAlert(item)}
                            className="px-2 py-1 text-[10px] font-mono bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 rounded cursor-pointer disabled:opacity-50"
                          >
                            Remind
                          </button>

                          {onNavigate && (
                            <button
                              type="button"
                              onClick={() => onNavigate(item.navigateSection)}
                              className="px-2 py-1 text-[10px] font-mono bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded cursor-pointer"
                            >
                              Open
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* SECTION 3: NOTIFICATIONS / REMINDERS & UNIFIED ACTIVITY TIMELINE      */}
      {/* ===================================================================== */}
      {sectionTab === 'timeline_reminders' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 5 Columns: Active Notifications & Reminder Queue */}
          <div className="lg:col-span-5 border border-slate-800/80 bg-slate-900/40 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-amber-400" />
                  <span>Notifications & Reminder Queue</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tenant-isolated reminder alerts for upcoming events, CRM follow-ups, and overdue
                  SLAs.
                </p>
              </div>
              <span className="text-xs font-mono text-amber-400">
                {kpis.unreadRemindersCount} Unread
              </span>
            </div>

            {reminderNotifications.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No reminder notifications dispatched yet. Click "Remind" on any event or activity to
                emit a notification.
              </div>
            ) : (
              <div className="space-y-3">
                {reminderNotifications.map((ntf) => {
                  const isAck = ntf.status === 'Acknowledged' || ntf.status === 'Read';
                  return (
                    <div
                      key={ntf.recordId}
                      className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                        isAck
                          ? 'border-slate-800/70 bg-slate-950/40 text-slate-400'
                          : ntf.priority === 'critical'
                          ? 'border-rose-500/40 bg-rose-950/20 text-slate-200'
                          : 'border-amber-500/30 bg-slate-950/80 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="font-bold text-white">{ntf.code}</span>
                        <span
                          className={
                            isAck ? 'text-emerald-400' : 'text-amber-300 font-semibold'
                          }
                        >
                          {ntf.status.toUpperCase()}
                        </span>
                      </div>
                      <div className="font-semibold text-white">{ntf.title}</div>
                      <div className="text-slate-400 font-mono text-[11px]">{ntf.subtitle}</div>
                      {ntf.notes && <p className="text-slate-300">{ntf.notes}</p>}

                      {!isAck && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            disabled={!canWrite || busyId === ntf.recordId}
                            onClick={() => void handleAcknowledgeNotification(ntf)}
                            className="px-2.5 py-1 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 rounded cursor-pointer disabled:opacity-50"
                          >
                            Acknowledge Reminder
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 7 Columns: Cross-Module Activity & Audit Timeline */}
          <div className="lg:col-span-7 border border-slate-800/80 bg-slate-900/40 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-400" />
                  <span>Cross-Module Activity & Audit Timeline</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Chronological stream of scheduled meetings, completed follow-ups, surfaced ERP
                  milestones, and immutable audit events.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {unifiedFeed.length} Timeline Entries
              </span>
            </div>

            <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
              {unifiedFeed.map((entry) => (
                <div
                  key={`tl-${entry.id}`}
                  className="p-3.5 rounded-lg border border-slate-800/80 bg-slate-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span className="text-emerald-400">
                        {entry.dateIso} {entry.startTime}
                      </span>
                      <span>·</span>
                      <span className="text-white font-semibold">{entry.code}</span>
                      <span>·</span>
                      <span className="text-slate-400">{entry.sourceBadgeLabel}</span>
                      <span>·</span>
                      <span className={businessConfig.theme.activeTextClass}>
                        {entry.linkedModuleLabel}
                      </span>
                    </div>
                    <div className="font-semibold text-white">{entry.title}</div>
                    <div className="text-slate-400 font-mono text-[11px]">
                      Assignee: {entry.assignedEmployeeName}
                      {entry.customerName ? ` · Client: ${entry.customerName}` : ''}
                      {entry.projectCode ? ` · Project: ${entry.projectCode}` : ''}
                    </div>
                    {entry.outcomeText && (
                      <div className="text-emerald-300 font-mono text-[11px]">
                        Outcome: {entry.outcomeText}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 font-mono">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        entry.isOverdue
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                          : entry.isCompleted
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      {entry.status.toUpperCase()}
                    </span>
                  </div>
                </div>
              ))}

              {/* Recent Calendar/Activity Audit Logs */}
              {auditLogs
                .filter(
                  (l) =>
                    l.action.startsWith('calendar.') || l.action.startsWith('activity.')
                )
                .slice(0, 8)
                .map((log) => (
                  <div
                    key={log.logId}
                    className="p-3 rounded border border-slate-800/60 bg-slate-950/30 text-xs font-mono space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="text-sky-400">{log.action}</span>
                      <span>
                        Actor: {log.actorName} ({log.actorRole})
                      </span>
                    </div>
                    <div className="text-slate-300 font-sans">{log.summary}</div>
                  </div>
                ))}
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: SCHEDULE CALENDAR EVENT                                      */}
      {/* ===================================================================== */}
      {showCreateEventModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">Schedule New Calendar Event</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configure title, event type, date/time, duration, location/meeting link,
                  attendees, assigned employee, customer, and project.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateEventModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateEventSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Event Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={evtTitle}
                    onChange={(e) => setEvtTitle(e.target.value)}
                    placeholder={`e.g., ${businessConfig.label} Q4 Executive Roadmap & Commercial Sync`}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Event Type *
                  </label>
                  <select
                    value={evtType}
                    onChange={(e) => setEvtType(e.target.value as CalendarEventType)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {EVENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Priority
                  </label>
                  <select
                    value={evtPriority}
                    onChange={(e) => setEvtPriority(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Event Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={evtDate}
                    onChange={(e) => setEvtDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Start Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={evtStartTime}
                      onChange={(e) => setEvtStartTime(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Duration (Mins) *
                    </label>
                    <select
                      value={evtDuration}
                      onChange={(e) => setEvtDuration(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                    >
                      <option value="15">15 mins</option>
                      <option value="30">30 mins</option>
                      <option value="45">45 mins</option>
                      <option value="60">60 mins (1h)</option>
                      <option value="90">90 mins (1.5h)</option>
                      <option value="120">120 mins (2h)</option>
                    </select>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Location or Video Meeting Link *
                  </label>
                  <input
                    type="text"
                    required
                    value={evtLocation}
                    onChange={(e) => setEvtLocation(e.target.value)}
                    placeholder="e.g., meet.nexvora.app/client-briefing or Conference Room B"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Assigned Employee *
                  </label>
                  <select
                    value={evtAssignee}
                    onChange={(e) => setEvtAssignee(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {employeeOptions.map((emp) => (
                      <option key={emp} value={emp}>
                        {emp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Attendees (Comma-Separated)
                  </label>
                  <input
                    type="text"
                    value={evtAttendeesInput}
                    onChange={(e) => setEvtAttendeesInput(e.target.value)}
                    placeholder="Ananya Deshmukh, Vikramaditya Rao"
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Customer / CRM Contact
                  </label>
                  <select
                    value={evtCustomerCode}
                    onChange={(e) => setEvtCustomerCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- Internal / No Customer Linked --</option>
                    {customersAndLeads.map((c) => (
                      <option key={c.recordId} value={c.code}>
                        {c.code} — {c.title} ({c.partyName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Linked Project
                  </label>
                  <select
                    value={evtProjectCode}
                    onChange={(e) => setEvtProjectCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- No Project Linked --</option>
                    {projects.map((p) => (
                      <option key={p.recordId} value={p.code}>
                        {p.code} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Agenda & Notes
                  </label>
                  <textarea
                    rows={2}
                    value={evtNotes}
                    onChange={(e) => setEvtNotes(e.target.value)}
                    placeholder="Meeting agenda, preparation checklist, and key discussion points..."
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2 flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={evtCreateNotification}
                      onChange={(e) => setEvtCreateNotification(e.target.checked)}
                    />
                    <span>Create Reminder Notification in Workspace Queue</span>
                  </label>

                  <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                    <span>Window:</span>
                    <span className="text-emerald-400">
                      {evtStartTime} – {computeEndTime(evtStartTime, Number(evtDuration) || 45)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateEventModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEvent}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submittingEvent ? 'Scheduling...' : 'Schedule Calendar Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: CREATE REUSABLE BUSINESS ACTIVITY                            */}
      {/* ===================================================================== */}
      {showCreateActivityModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Create Reusable Business Activity
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Log a Call, Meeting, Follow-Up, Task, or Reminder linked to Customers/CRM, Sales,
                  Projects, Employees, or Helpdesk.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateActivityModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateActivitySubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Activity Type *
                  </label>
                  <select
                    value={actType}
                    onChange={(e) => setActType(e.target.value as BusinessActivityType)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {ACTIVITY_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Linked ERP Module *
                  </label>
                  <select
                    value={actLinkedModule}
                    onChange={(e) => {
                      setActLinkedModule(e.target.value as ActivityLinkedModule);
                      setActLinkedRecordCode('');
                    }}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {LINKED_MODULES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Activity Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={actTitle}
                    onChange={(e) => setActTitle(e.target.value)}
                    placeholder="e.g., Commercial Quote Follow-Up Call & Technical Sign-Off"
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Link Specific Module Record
                  </label>
                  <select
                    value={actLinkedRecordCode}
                    onChange={(e) => setActLinkedRecordCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- Select Record from {getLinkedModuleLabel(actLinkedModule)} --</option>
                    {linkedModuleEntities.map((ent) => (
                      <option key={ent.code} value={ent.code}>
                        {ent.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Assigned Employee *
                  </label>
                  <select
                    value={actAssignee}
                    onChange={(e) => setActAssignee(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {employeeOptions.map((emp) => (
                      <option key={emp} value={emp}>
                        {emp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Due Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={actDueDate}
                    onChange={(e) => setActDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Due Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={actDueTime}
                      onChange={(e) => setActDueTime(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Duration (Mins)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={480}
                      value={actDuration}
                      onChange={(e) => setActDuration(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Customer / Contact
                  </label>
                  <select
                    value={actCustomerCode}
                    onChange={(e) => setActCustomerCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- Optional Customer / Lead --</option>
                    {customersAndLeads.map((c) => (
                      <option key={c.recordId} value={c.code}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Linked Project
                  </label>
                  <select
                    value={actProjectCode}
                    onChange={(e) => setActProjectCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- Optional Project --</option>
                    {projects.map((p) => (
                      <option key={p.recordId} value={p.code}>
                        {p.code} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Channel / Location / Meeting Link
                  </label>
                  <input
                    type="text"
                    value={actLocation}
                    onChange={(e) => setActLocation(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Participants / Attendees
                  </label>
                  <input
                    type="text"
                    value={actAttendeesInput}
                    onChange={(e) => setActAttendeesInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Activity Notes & Context
                  </label>
                  <textarea
                    rows={2}
                    value={actNotes}
                    onChange={(e) => setActNotes(e.target.value)}
                    placeholder="Call script, follow-up objectives, or SLA resolution checklist..."
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateActivityModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingActivity}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submittingActivity ? 'Saving Activity...' : 'Save Business Activity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: COMPLETE EVENT / ACTIVITY & LOG OUTCOME                      */}
      {/* ===================================================================== */}
      {completingItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">
                Complete {completingItem.code} & Log Outcome
              </h3>
              <button
                type="button"
                onClick={() => setCompletingItem(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickCompleteItem} className="space-y-4">
              <div className="text-xs text-slate-300">
                Completing: <strong className="text-white">{completingItem.title}</strong>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Outcome Summary / Call Notes
                </label>
                <textarea
                  rows={3}
                  value={completionOutcomeNote}
                  onChange={(e) => setCompletionOutcomeNote(e.target.value)}
                  placeholder="Record key decisions, client confirmation, or next follow-up step..."
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCompletingItem(null)}
                  className="px-3 py-1.5 text-xs bg-slate-800 text-slate-300 rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === completingItem.id}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded cursor-pointer"
                >
                  Mark Completed
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CalendarActivitiesView;
