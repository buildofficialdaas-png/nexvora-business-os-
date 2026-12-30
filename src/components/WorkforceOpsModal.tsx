import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  FileText,
  History,
  Loader2,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { TenantSecurityContext, WorkspaceRecord, WorkspaceMember } from '../types/domain';
import {
  createShiftHandoverRecord,
  recordEmployeeDeparture,
  recordWorkQualityReview,
  recordEmployeeAttendance,
  calculateWorkforceOperationalMetrics,
  createFestiveGigPosting,
  submitGigCandidateApplication,
  type DepartureReason,
} from '../services/workforceOperationsService';
import { formatIndianDate, formatInr } from '../lib/indiaBusiness';

interface WorkforceOpsModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: WorkspaceRecord[];
  members: WorkspaceMember[];
  securityContext: TenantSecurityContext;
  canWrite: boolean;
  notify: (tone: 'info' | 'warning' | 'error', title: string, message: string) => void;
  notifyError: (err: unknown) => void;
}

export const WorkforceOpsModal: React.FC<WorkforceOpsModalProps> = ({
  isOpen,
  onClose,
  records,
  members,
  securityContext,
  canWrite,
  notify,
  notifyError,
}) => {
  const [activeTab, setActiveTab] = useState<'roster' | 'handover' | 'reviews' | 'departures' | 'festive_hiring' | 'analytics'>('roster');
  const [submitting, setSubmitting] = useState(false);

  // Festive Gig Staffing state
  const [gigRole, setGigRole] = useState('Festive Rush Counter & Packing Assistant');
  const [gigHeadcount, setGigHeadcount] = useState('2');
  const [gigDays, setGigDays] = useState('10');
  const [gigDailyPay, setGigDailyPay] = useState('650');
  const [gigShiftTiming, setGigShiftTiming] = useState('11:00 AM - 9:00 PM');
  const [gigLocation, setGigLocation] = useState('Main Showroom / Billing Floor');
  const [gigPhone, setGigPhone] = useState('+91 98765 43210');
  const [gigPerks, setGigPerks] = useState('Meals provided + festival bonus on peak days');
  const [activeApplyingPostId, setActiveApplyingPostId] = useState<string | null>(null);
  const [candName, setCandName] = useState('');
  const [candPhone, setCandPhone] = useState('');
  const [candExp, setCandExp] = useState('1 year retail packing / billing help');

  // Handover state
  const [shiftName, setShiftName] = useState('Morning Kitchen Prep & Retail Counter');
  const [outgoingStaff, setOutgoingStaff] = useState('');
  const [incomingStaff, setIncomingStaff] = useState('');
  const [unresolvedIssues, setUnresolvedIssues] = useState('');
  const [cashDrawerFloat, setCashDrawerFloat] = useState('2500');
  const [handoverNotes, setHandoverNotes] = useState('');

  // Review state
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [reviewStatus, setReviewStatus] = useState<'Approved' | 'Changes Requested'>('Approved');
  const [qualityRating, setQualityRating] = useState<'Satisfactory' | 'Needs Coaching' | 'Outstanding'>('Satisfactory');
  const [reviewNotes, setReviewNotes] = useState('');

  // Departure state
  const [departingEmpId, setDepartingEmpId] = useState('');
  const [departureDate, setDepartureDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [departureReason, setDepartureReason] = useState<DepartureReason>('Better Opportunity');
  const [handoverCompleted, setHandoverCompleted] = useState(true);
  const [eligibleForRehire, setEligibleForRehire] = useState(true);
  const [settlementNotes, setSettlementNotes] = useState('');

  // Attendance check-in state
  const [attEmpId, setAttEmpId] = useState('');
  const [attShift, setAttShift] = useState('Morning Shift');
  const [attStatus, setAttStatus] = useState<'Present' | 'Absent' | 'Half Day' | 'Late'>('Present');
  const [attHours, setAttHours] = useState('8');
  const [attOvertime, setAttOvertime] = useState('0');

  const metrics = useMemo(
    () => calculateWorkforceOperationalMetrics(records, securityContext.workspaceId),
    [records, securityContext.workspaceId]
  );

  const employees = useMemo(
    () => records.filter((r) => r.module === 'employee'),
    [records]
  );

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Active' || e.status === 'Probation'),
    [employees]
  );

  const alumniEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Alumni' || e.status === 'Departed'),
    [employees]
  );

  const pendingTasks = useMemo(
    () => records.filter((r) => r.module === 'task'),
    [records]
  );

  const handovers = useMemo(
    () => records.filter((r) => r.module === 'business_activity' && r.category === 'Workforce Handover'),
    [records]
  );

  const gigPostings = useMemo(
    () => records.filter((r) => r.module === 'business_activity' && r.category === 'Festive Gig Staffing'),
    [records]
  );

  const gigCandidates = useMemo(
    () => records.filter((r) => r.module === 'business_activity' && r.category === 'Gig Staff Candidate'),
    [records]
  );

  if (!isOpen) return null;

  const handleHandoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outgoingStaff.trim() || !incomingStaff.trim()) {
      notify('warning', 'Missing Staff', 'Both outgoing and incoming employee names are required for shift handover.');
      return;
    }
    setSubmitting(true);
    try {
      await createShiftHandoverRecord(securityContext, {
        shiftName,
        outgoingEmployeeName: outgoingStaff.trim(),
        incomingEmployeeName: incomingStaff.trim(),
        unresolvedIssues: unresolvedIssues.trim(),
        cashDrawerFloat: Number(cashDrawerFloat) || 0,
        notes: handoverNotes.trim(),
      });
      notify('info', 'Shift Handover Recorded', `Handover from ${outgoingStaff} to ${incomingStaff} logged with cash float verification.`);
      setUnresolvedIssues('');
      setHandoverNotes('');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaskId) {
      notify('warning', 'Select Task', 'Please select an assigned task to review.');
      return;
    }
    if (!reviewNotes.trim()) {
      notify('warning', 'Notes Required', 'Please provide constructive, evidence-based feedback.');
      return;
    }
    setSubmitting(true);
    try {
      await recordWorkQualityReview(
        securityContext,
        {
          taskId: selectedTaskId,
          reviewStatus,
          qualityRating,
          reviewNotes: reviewNotes.trim(),
          managerName: securityContext.actorName,
        },
        records
      );
      notify('info', 'Work Quality Reviewed', `Recorded ${qualityRating} review for selected task.`);
      setReviewNotes('');
      setSelectedTaskId('');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDepartureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!departingEmpId) {
      notify('warning', 'Select Employee', 'Please select the departing employee.');
      return;
    }
    setSubmitting(true);
    try {
      await recordEmployeeDeparture(
        securityContext,
        {
          employeeRecordId: departingEmpId,
          departureDateIso: departureDate,
          departureReason,
          handoverCompleted,
          eligibleForRehire,
          finalSettlementNotes: settlementNotes.trim(),
        },
        records
      );
      notify('info', 'Departure Recorded', `Transitioned employee to Alumni. Handover verified: ${handoverCompleted ? 'Yes' : 'No'}.`);
      setSettlementNotes('');
      setDepartingEmpId('');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttendanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attEmpId) {
      notify('warning', 'Select Staff', 'Please select an employee.');
      return;
    }
    const emp = employees.find((e) => e.recordId === attEmpId);
    if (!emp) return;

    setSubmitting(true);
    try {
      await recordEmployeeAttendance(securityContext, {
        employeeRecordId: emp.recordId,
        employeeName: emp.title,
        shiftName: attShift,
        status: attStatus,
        hoursWorked: Number(attHours) || 8,
        overtimeHours: Number(attOvertime) || 0,
      });
      notify('info', 'Attendance Logged', `Marked ${emp.title} as ${attStatus} for ${attShift}.`);
      setAttHours('8');
      setAttOvertime('0');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFestiveGigSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gigRole.trim()) {
      notify('warning', 'Role Required', 'Please specify the temporary job role.');
      return;
    }
    setSubmitting(true);
    try {
      await createFestiveGigPosting(securityContext, {
        jobRole: gigRole.trim(),
        headcountNeeded: Number(gigHeadcount) || 2,
        durationDays: Number(gigDays) || 10,
        startDateIso: new Date().toISOString().slice(0, 10),
        dailyPayInr: Number(gigDailyPay) || 600,
        shiftTiming: gigShiftTiming.trim(),
        workLocation: gigLocation.trim(),
        contactPhone: gigPhone.trim(),
        perksNotes: gigPerks.trim(),
      });
      notify(
        'info',
        'Festive Hiring Broadcast Live',
        `Dispatched call for ${gigHeadcount}x ${gigRole} at ₹${gigDailyPay}/day to local candidate channels.`
      );
      setGigRole('');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCandidateApplySubmit = async (e: React.FormEvent, postingId: string) => {
    e.preventDefault();
    if (!candName.trim() || !candPhone.trim()) {
      notify('warning', 'Details Required', 'Candidate name and mobile phone are required.');
      return;
    }
    setSubmitting(true);
    try {
      await submitGigCandidateApplication(securityContext, {
        postingId,
        candidateName: candName.trim(),
        candidatePhone: candPhone.trim(),
        experienceSummary: candExp.trim(),
        immediateAvailability: true,
      });
      notify(
        'info',
        'Candidate Recorded',
        `Added candidate ${candName} (+91) with direct calling access.`
      );
      setCandName('');
      setCandPhone('');
      setActiveApplyingPostId(null);
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <span>Workforce Operations & Shift Management Console</span>
                <span className="text-xs font-normal text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                  Magic Chilli / Ground Floor Operations
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Observable attendance, verifiable shift handovers, fair work quality reviews, and retention tracking.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Operational Alerts Bar */}
        {metrics.operationalAlerts.length > 0 && (
          <div className="px-5 py-2.5 bg-amber-950/30 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-amber-300 font-medium truncate">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{metrics.operationalAlerts[0].title}:</span>
              <span className="text-amber-200/80 font-normal truncate">{metrics.operationalAlerts[0].description}</span>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 bg-amber-500/20 text-amber-300 rounded border border-amber-500/40 shrink-0">
              {metrics.operationalAlerts.length} Alerts Active
            </span>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950/40 text-xs px-5">
          {[
            { id: 'roster', label: 'Roster & Check-In', count: activeEmployees.length },
            { id: 'festive_hiring', label: 'Festive & Gig Staffing Hub', count: gigPostings.length },
            { id: 'handover', label: 'Shift Handovers', count: handovers.length },
            { id: 'reviews', label: 'Work Quality Reviews', count: pendingTasks.length },
            { id: 'departures', label: 'Departures & Retention', count: alumniEmployees.length },
            { id: 'analytics', label: 'Visual Operational Trends', count: null },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`py-3 px-3 font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'border-emerald-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== null && (
                <span className="px-1.5 py-0.2 bg-slate-800 text-slate-300 rounded-full text-[10px] font-mono">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 text-xs space-y-5">
          {/* TAB 1: ROSTER & CHECK-IN */}
          {activeTab === 'roster' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-slate-400 text-[11px]">Active Floor & Kitchen Staff</div>
                  <div className="text-xl font-bold text-white font-mono mt-0.5">{metrics.activeEmployeesCount} Active</div>
                  <div className="text-[10px] text-slate-500 mt-1">{metrics.probationCount} on probation period</div>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-slate-400 text-[11px]">7-Day Attendance Punctuality</div>
                  <div className="text-xl font-bold text-emerald-400 font-mono mt-0.5">{metrics.attendanceRatePct}%</div>
                  <div className="text-[10px] text-slate-500 mt-1">Based on verifiable shift sign-ins</div>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-slate-400 text-[11px]">Cumulative Overtime Hours</div>
                  <div className="text-xl font-bold text-sky-400 font-mono mt-0.5">{metrics.totalOvertimeHours} Hours</div>
                  <div className="text-[10px] text-slate-500 mt-1">Recorded in attendance roster</div>
                </div>
              </div>

              {/* Log Attendance Check-In Form */}
              {canWrite && (
                <form onSubmit={handleAttendanceSubmit} className="p-4 bg-slate-950/80 border border-slate-800 rounded-lg space-y-3">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-emerald-400" />
                    <span>Quick Shift Attendance Check-In</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 text-[11px] mb-1">Employee</label>
                      <select
                        value={attEmpId}
                        onChange={(e) => setAttEmpId(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="">— Select Employee —</option>
                        {activeEmployees.map((e) => (
                          <option key={e.recordId} value={e.recordId}>
                            {e.title} ({e.code}) — {e.category || 'General'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Shift</label>
                      <select
                        value={attShift}
                        onChange={(e) => setAttShift(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="Morning Shift">Morning (7 AM - 3 PM)</option>
                        <option value="Evening Shift">Evening (3 PM - 11 PM)</option>
                        <option value="Night / Banquet">Night / Banquet Service</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Status</label>
                      <select
                        value={attStatus}
                        onChange={(e) => setAttStatus(e.target.value as any)}
                        className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="Present">Present (Full Shift)</option>
                        <option value="Late">Late Check-In</option>
                        <option value="Half Day">Half Day</option>
                        <option value="Absent">Absent</option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded cursor-pointer transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Log Check-In</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Active Employees List */}
              <div className="border border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-950 border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                    <tr>
                      <th className="py-2.5 px-3">Employee</th>
                      <th className="py-2.5 px-3">Role / Department</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Base Salary</th>
                      <th className="py-2.5 px-3 text-right">Joining Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-900/30">
                    {activeEmployees.map((e) => (
                      <tr key={e.recordId} className="hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 font-medium text-white">
                          <div>{e.title}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{e.code}</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{e.subtitle || e.category || 'Kitchen & Floor'}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                            e.status === 'Active' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' : 'bg-sky-500/10 text-sky-400 border border-sky-500/30'
                          }`}>
                            {e.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-white">
                          ₹{e.amount.toLocaleString()}/mo
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          {formatIndianDate(e.dateIso)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: SHIFT HANDOVERS */}
          {activeTab === 'handover' && (
            <div className="space-y-4">
              {canWrite && (
                <form onSubmit={handleHandoverSubmit} className="p-4 bg-slate-950/80 border border-slate-800 rounded-lg space-y-3">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-sky-400" />
                    <span>Log Shift Handover & Float Verification</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Shift Name / Operation</label>
                      <input
                        type="text"
                        value={shiftName}
                        onChange={(e) => setShiftName(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                        placeholder="e.g. Lunch Service to Evening Rush"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Verified Cash Float (₹ INR)</label>
                      <input
                        type="number"
                        min="0"
                        value={cashDrawerFloat}
                        onChange={(e) => setCashDrawerFloat(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Outgoing Employee (Handing Over)</label>
                      <input
                        type="text"
                        required
                        value={outgoingStaff}
                        onChange={(e) => setOutgoingStaff(e.target.value)}
                        placeholder="e.g. Ramesh Kumar (Morning Lead)"
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Incoming Employee (Taking Over)</label>
                      <input
                        type="text"
                        required
                        value={incomingStaff}
                        onChange={(e) => setIncomingStaff(e.target.value)}
                        placeholder="e.g. Suresh Verma (Evening Lead)"
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 text-[11px] mb-1">Unresolved Issues / Pending Prep</label>
                      <textarea
                        rows={2}
                        value={unresolvedIssues}
                        onChange={(e) => setUnresolvedIssues(e.target.value)}
                        placeholder="e.g. Samosa filling low (prep ongoing in kitchen), Table 4 requested bill split..."
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-1.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded cursor-pointer transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Clock className="w-3.5 h-3.5" />}
                      <span>Save Handover Log</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Handover History List */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-300">Logged Shift Handovers ({handovers.length})</div>
                {handovers.length === 0 ? (
                  <div className="p-6 text-center border border-dashed border-slate-800 rounded-lg text-slate-500">
                    No shift handovers logged yet. Regular handovers prevent operational gaps between morning and evening shifts.
                  </div>
                ) : (
                  handovers.map((h) => (
                    <div key={h.recordId} className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-white">{h.code}</span>
                          <span className="font-medium text-white">{h.title}</span>
                          <span className="px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded text-[10px] font-mono">
                            Float: ₹{h.amount.toLocaleString()}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400">{formatIndianDate(h.dateIso)}</span>
                      </div>
                      <div className="text-[11px] text-slate-300">{h.subtitle}</div>
                      {h.notes && (
                        <div className="text-[11px] text-slate-400 bg-slate-900/60 p-2 rounded border border-slate-800/80 whitespace-pre-wrap">
                          {h.notes}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 3: WORK QUALITY REVIEWS */}
          {activeTab === 'reviews' && (
            <div className="space-y-4">
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg text-slate-300 text-[11px] leading-relaxed">
                <span className="font-semibold text-white">Fair & Evidence-Based Performance Policy:</span> Reviews must reflect observable outcomes against assigned task specifications. Staff must receive constructive coaching notes, and are never disparaged with derogatory labels.
              </div>

              {canWrite && (
                <form onSubmit={handleReviewSubmit} className="p-4 bg-slate-950/80 border border-slate-800 rounded-lg space-y-3">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-emerald-400" />
                    <span>Evaluate Task Work Quality</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-3">
                      <label className="block text-slate-400 text-[11px] mb-1">Select Execution Task</label>
                      <select
                        value={selectedTaskId}
                        onChange={(e) => setSelectedTaskId(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="">— Select Task to Review —</option>
                        {pendingTasks.map((t) => (
                          <option key={t.recordId} value={t.recordId}>
                            {t.code} — {t.title} [Status: {t.status}] (Assignee: {t.partyName || 'Unassigned'})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Quality Rating</label>
                      <select
                        value={qualityRating}
                        onChange={(e) => setQualityRating(e.target.value as any)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="Satisfactory">Satisfactory (Meets Standard)</option>
                        <option value="Outstanding">Outstanding (Exceeds Criteria)</option>
                        <option value="Needs Coaching">Needs Coaching (Constructive)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Review Outcome</label>
                      <select
                        value={reviewStatus}
                        onChange={(e) => setReviewStatus(e.target.value as any)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="Approved">Approved & Completed</option>
                        <option value="Changes Requested">Changes Requested (Rework Required)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-slate-400 text-[11px] mb-1">Constructive Manager Notes & Observable Evidence</label>
                      <textarea
                        rows={2}
                        required
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="e.g. Samosa preparation and fry temperature maintained at 170°C. Batch finished on schedule with zero wastage."
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded cursor-pointer transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>Save Work Quality Review</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 4: DEPARTURES & RETENTION */}
          {activeTab === 'departures' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-slate-400 text-[11px]">Recorded Departures (Alumni)</div>
                  <div className="text-xl font-bold text-white font-mono mt-0.5">{metrics.totalDeparturesCount} Departed</div>
                  <div className="text-[10px] text-slate-500 mt-1">Total recorded departures</div>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-slate-400 text-[11px]">Staff Turnover Rate</div>
                  <div className="text-xl font-bold text-amber-400 font-mono mt-0.5">{metrics.turnoverRatePct}%</div>
                  <div className="text-[10px] text-slate-500 mt-1">Departures vs total roster</div>
                </div>
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-slate-400 text-[11px]">Average Tenure</div>
                  <div className="text-xl font-bold text-sky-400 font-mono mt-0.5">{metrics.averageTenureDays} Days</div>
                  <div className="text-[10px] text-slate-500 mt-1">Average duration before exit</div>
                </div>
              </div>

              {canWrite && (
                <form onSubmit={handleDepartureSubmit} className="p-4 bg-slate-950/80 border border-slate-800 rounded-lg space-y-3">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <UserMinus className="w-4 h-4 text-rose-400" />
                    <span>Record Employee Departure & Handover Sign-Off</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Departing Employee</label>
                      <select
                        value={departingEmpId}
                        onChange={(e) => setDepartingEmpId(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="">— Select Employee —</option>
                        {activeEmployees.map((e) => (
                          <option key={e.recordId} value={e.recordId}>
                            {e.title} ({e.code}) — {e.subtitle || 'General'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Departure Date</label>
                      <input
                        type="date"
                        value={departureDate}
                        onChange={(e) => setDepartureDate(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 text-[11px] mb-1">Primary Departure Reason</label>
                      <select
                        value={departureReason}
                        onChange={(e) => setDepartureReason(e.target.value as any)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="Better Opportunity">Better Opportunity (Higher compensation)</option>
                        <option value="Personal / Family Relocation">Personal / Family Relocation</option>
                        <option value="Commute / Health">Commute Distance or Health Issue</option>
                        <option value="Seasonal Return to Hometown">Seasonal Return to Hometown</option>
                        <option value="Contract Completed">Contract / Temporary Period Completed</option>
                        <option value="Involuntary">Involuntary Termination / Role Redundant</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-4 pt-4">
                      <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={handoverCompleted}
                          onChange={(e) => setHandoverCompleted(e.target.checked)}
                          className="rounded bg-slate-900 border-slate-700 text-emerald-500"
                        />
                        <span>Handover Completed</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                        <input
                          type="checkbox"
                          checked={eligibleForRehire}
                          onChange={(e) => setEligibleForRehire(e.target.checked)}
                          className="rounded bg-slate-900 border-slate-700 text-emerald-500"
                        />
                        <span>Eligible for Rehire</span>
                      </label>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 text-[11px] mb-1">Final Settlement & Exit Notes</label>
                      <textarea
                        rows={2}
                        value={settlementNotes}
                        onChange={(e) => setSettlementNotes(e.target.value)}
                        placeholder="Final dues calculated, uniforms and keys surrendered..."
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-1.5 bg-rose-500 hover:bg-rose-400 text-white font-semibold rounded cursor-pointer transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserMinus className="w-3.5 h-3.5" />}
                      <span>Record Departure & Transition to Alumni</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Alumni Records */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">Alumni Roster ({alumniEmployees.length})</div>
                {alumniEmployees.map((al) => (
                  <div key={al.recordId} className="p-3 bg-slate-950/50 border border-slate-800 rounded-lg flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-white">{al.title} ({al.code})</div>
                      <div className="text-[11px] text-slate-400">{al.subtitle || 'Departed'}</div>
                    </div>
                    <span className="px-2 py-0.5 bg-slate-800 text-slate-400 rounded text-[10px] font-mono">
                      Alumni
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: VISUAL OPERATIONAL TRENDS */}
          {activeTab === 'analytics' && (
            <div className="space-y-5">
              {/* 7-Day Attendance Trend Chart */}
              <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-lg space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <span>7-Day Observable Attendance & Check-In Trends</span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">Average: {metrics.attendanceRatePct}%</span>
                </div>

                <div className="grid grid-cols-7 gap-2 pt-2">
                  {metrics.sevenDayAttendanceTrend.map((d) => {
                    const total = d.presentCount + d.absentCount;
                    const pct = total > 0 ? Math.round((d.presentCount / total) * 100) : 100;
                    return (
                      <div key={d.dateIso} className="flex flex-col items-center gap-1.5 text-center">
                        <div className="text-[10px] text-slate-400 font-mono">{d.dayLabel}</div>
                        <div className="w-full h-24 bg-slate-900 rounded flex flex-col justify-end p-1 border border-slate-800">
                          <div
                            className={`w-full rounded transition-all ${
                              pct >= 85 ? 'bg-emerald-500' : pct >= 70 ? 'bg-amber-500' : 'bg-rose-500'
                            }`}
                            style={{ height: `${Math.max(15, pct)}%` }}
                          />
                        </div>
                        <div className="text-[10px] font-mono font-semibold text-white">{d.presentCount}P / {d.absentCount}A</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Departure Reasons Breakdown */}
              {Object.keys(metrics.departureReasonsBreakdown).length > 0 && (
                <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-lg space-y-3">
                  <div className="text-xs font-semibold text-white">Turnover Reason Distribution</div>
                  <div className="space-y-2">
                    {Object.entries(metrics.departureReasonsBreakdown).map(([reason, count]) => {
                      const pct = Math.round((count / Math.max(1, metrics.totalDeparturesCount)) * 100);
                      return (
                        <div key={reason} className="space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-300">{reason}</span>
                            <span className="font-mono text-slate-400">{count} staff ({pct}%)</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                            <div className="h-full bg-sky-500" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: FESTIVE & GIG STAFFING HUB */}
          {activeTab === 'festive_hiring' && (
            <div className="space-y-6">
              {/* Promotional / Explainer Banner */}
              <div className="p-4 rounded-xl border border-emerald-500/30 bg-gradient-to-r from-emerald-950/40 to-slate-900/80 space-y-2">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                  <Sparkles className="w-4 h-4 animate-pulse" />
                  <span>On-Demand Festive & Peak-Rush Staffing Network</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Tyohar ya festive rush me dukan par customers badh jaate hain? Bina permanent employee hire kiye aur bina lambi salary commitment ke, seedha local area me WhatsApp/SMS broadcast bhejiye aur 10-15 din ke temporary billing & packing assistants hire kijiye.
                </p>
              </div>

              {/* Grid: Create Posting + Active Postings List */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Create Hiring Post Form */}
                <form
                  onSubmit={handleFestiveGigSubmit}
                  className="lg:col-span-5 p-5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="font-semibold text-white">Post Temporary Festive Job</span>
                    <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">
                      Local Broadcast
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 font-medium">Temporary Role / Requirement</label>
                    <input
                      type="text"
                      required
                      value={gigRole}
                      onChange={(e) => setGigRole(e.target.value)}
                      placeholder="e.g. Festive Rush Counter & Packing Assistant"
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400 font-medium">Headcount Needed</label>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        required
                        value={gigHeadcount}
                        onChange={(e) => setGigHeadcount(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400 font-medium">Duration (Days)</label>
                      <input
                        type="number"
                        min="1"
                        max="60"
                        required
                        value={gigDays}
                        onChange={(e) => setGigDays(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400 font-medium">Daily Payout (₹/day)</label>
                      <input
                        type="number"
                        min="200"
                        step="50"
                        required
                        value={gigDailyPay}
                        onChange={(e) => setGigDailyPay(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400 font-medium">Shift Timing</label>
                      <input
                        type="text"
                        required
                        value={gigShiftTiming}
                        onChange={(e) => setGigShiftTiming(e.target.value)}
                        placeholder="e.g. 11:00 AM - 9:00 PM"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 font-medium">Store Floor / Work Location</label>
                    <input
                      type="text"
                      required
                      value={gigLocation}
                      onChange={(e) => setGigLocation(e.target.value)}
                      placeholder="e.g. Main Showroom / Billing Floor"
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 font-medium">Contact Phone for Inquiries</label>
                    <input
                      type="text"
                      required
                      value={gigPhone}
                      onChange={(e) => setGigPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 font-medium">Perks & Extras (Optional)</label>
                    <input
                      type="text"
                      value={gigPerks}
                      onChange={(e) => setGigPerks(e.target.value)}
                      placeholder="e.g. Meals provided + festival bonus on peak days"
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !canWrite}
                    className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-lg text-xs transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Broadcast Hiring Call Now</span>
                  </button>
                </form>

                {/* Right Column: Active Postings & Applied Candidates Pool */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="font-semibold text-white">Active Postings & Shortlisted Candidates</span>
                    <span className="text-[11px] font-mono text-slate-400">{gigPostings.length} Postings Active</span>
                  </div>

                  {gigPostings.length === 0 ? (
                    <div className="p-8 text-center border border-dashed border-slate-800 rounded-xl space-y-3 bg-slate-950/30">
                      <Users className="w-8 h-8 text-slate-600 mx-auto" />
                      <div className="text-slate-300 font-medium">No temporary staffing postings active yet</div>
                      <p className="text-slate-500 text-[11px] max-w-sm mx-auto">
                        Fill out the form on the left to broadcast a temporary festive hiring call to local candidates.
                      </p>
                    </div>
                  ) : (
                    gigPostings.map((post) => {
                      let meta: any = {};
                      try {
                        meta = JSON.parse(post.notes || '{}');
                      } catch {
                        meta = {};
                      }
                      const applicants = gigCandidates.filter((c) => {
                        try {
                          const cMeta = JSON.parse(c.notes || '{}');
                          return cMeta.postingId === post.recordId;
                        } catch {
                          return false;
                        }
                      });

                      return (
                        <div key={post.recordId} className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="font-semibold text-white text-sm flex items-center gap-2">
                                <span>{post.title}</span>
                                <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded text-[10px]">
                                  {post.status}
                                </span>
                              </div>
                              <div className="text-slate-400 text-[11px] mt-0.5">
                                {meta.workLocation || 'Main Store Floor'} · {meta.shiftTiming || 'Day Shift'}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-emerald-400 font-mono font-bold text-sm">₹{meta.dailyPayInr || 600}/day</div>
                              <div className="text-[10px] text-slate-500 font-mono">{meta.durationDays || 10} Days Required</div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-900 text-[11px]">
                            <span className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded text-slate-300">
                              Needed: <strong>{meta.headcountNeeded || 2} Staff</strong>
                            </span>
                            <span className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded text-slate-300">
                              Contact: <strong className="font-mono text-emerald-300">{meta.contactPhone || '+91'}</strong>
                            </span>
                            {meta.perksNotes && (
                              <span className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded text-amber-300">
                                {meta.perksNotes}
                              </span>
                            )}
                          </div>

                          {/* Quick Candidate Inward Application (Simulated WhatsApp/Phone Response) */}
                          <div className="pt-2 border-t border-slate-900">
                            {activeApplyingPostId === post.recordId ? (
                              <form
                                onSubmit={(e) => handleCandidateApplySubmit(e, post.recordId)}
                                className="p-3 bg-slate-900/80 border border-slate-800 rounded-lg space-y-3"
                              >
                                <div className="text-xs font-semibold text-emerald-400">
                                  Record Interested Candidate (From WhatsApp / Phone)
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    required
                                    placeholder="Candidate Name"
                                    value={candName}
                                    onChange={(e) => setCandName(e.target.value)}
                                    className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-white text-xs"
                                  />
                                  <input
                                    type="text"
                                    required
                                    placeholder="Mobile / Phone (+91)"
                                    value={candPhone}
                                    onChange={(e) => setCandPhone(e.target.value)}
                                    className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-white text-xs font-mono"
                                  />
                                </div>
                                <input
                                  type="text"
                                  placeholder="Previous Experience / Role fit"
                                  value={candExp}
                                  onChange={(e) => setCandExp(e.target.value)}
                                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-white text-xs"
                                />
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setActiveApplyingPostId(null)}
                                    className="px-2.5 py-1 text-slate-400 hover:text-white text-xs"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded text-xs"
                                  >
                                    Save Candidate
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] text-slate-400">
                                  {applicants.length} candidate(s) responded
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveApplyingPostId(post.recordId);
                                    setCandName('');
                                    setCandPhone('');
                                  }}
                                  className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-emerald-400 rounded text-xs transition-colors flex items-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Record Candidate Response</span>
                                </button>
                              </div>
                            )}

                            {/* Applicants list */}
                            {applicants.length > 0 && (
                              <div className="mt-3 space-y-2">
                                {applicants.map((cand) => {
                                  let cMeta: any = {};
                                  try {
                                    cMeta = JSON.parse(cand.notes || '{}');
                                  } catch {
                                    cMeta = {};
                                  }
                                  return (
                                    <div
                                      key={cand.recordId}
                                      className="p-2.5 bg-slate-900 border border-slate-800/80 rounded flex items-center justify-between text-xs"
                                    >
                                      <div>
                                        <div className="font-semibold text-white">{cand.title}</div>
                                        <div className="text-[11px] text-slate-400">{cMeta.experienceSummary}</div>
                                      </div>
                                      <div className="flex items-center gap-3">
                                        <a
                                          href={`tel:${cand.partyName}`}
                                          className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/40 rounded font-mono font-medium text-[11px] transition-colors"
                                        >
                                          Call: {cand.partyName}
                                        </a>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
