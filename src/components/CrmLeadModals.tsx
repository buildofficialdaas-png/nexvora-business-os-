import React, { useState, useMemo } from 'react';
import {
  Calendar,
  CheckCircle,
  Clock,
  Edit2,
  Mail,
  Phone,
  User,
  X,
  AlertTriangle,
  Building,
  DollarSign,
  ArrowRight,
  Plus,
  Check,
  Send,
  UserCheck,
  History,
  Tag,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import type {
  AuditLog,
  TenantSecurityContext,
  WorkspaceMember,
  WorkspaceRecord,
} from '../types/domain';
import {
  createLead,
  updateLeadDetails,
  updateLeadStage,
  scheduleLeadFollowUp,
  completeLeadFollowUp,
  getLeadActivityTimeline,
  type CreateLeadInput,
  type UpdateLeadDetailsInput,
} from '../services/crmService';
import { StatusBadge } from './ui/DesignSystem';
import { formatIndianDate, formatIndianDateTime } from '../lib/indiaBusiness';

const LEAD_STAGES = [
  'New Inquiry',
  'Qualified',
  'Proposal Sent',
  'Negotiation',
  'Follow-up Scheduled',
  'Closed Won',
  'Closed Lost',
];

const LEAD_SOURCES = [
  'Inbound Website',
  'Referral / Word of Mouth',
  'Trade Expo / Conference',
  'LinkedIn Outreach',
  'WhatsApp Business',
  'Channel Partner',
  'Direct Cold Call',
  'Existing Client Upsell',
];

interface CreateLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (leadId: string) => void;
  members: WorkspaceMember[];
  securityContext: TenantSecurityContext;
  notify: (tone: 'info' | 'warning' | 'error', title: string, message: string) => void;
  notifyError: (err: unknown) => void;
}

export const CreateLeadModal: React.FC<CreateLeadModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  members,
  securityContext,
  notify,
  notifyError,
}) => {
  const [title, setTitle] = useState('');
  const [partyName, setPartyName] = useState('');
  const [partyEmail, setPartyEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('50000');
  const [source, setSource] = useState('Inbound Website');
  const [stage, setStage] = useState('New Inquiry');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [nextFollowUpDateIso, setNextFollowUpDateIso] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !partyName.trim()) {
      notify('warning', 'Missing Required Fields', 'Deal Title and Prospect / Organization Name are required.');
      return;
    }

    setSubmitting(true);
    try {
      const assignedMember = members.find((m) => m.memberId === assignedEmployeeId);
      const leadId = await createLead(securityContext, {
        title: title.trim(),
        partyName: partyName.trim(),
        partyEmail: partyEmail.trim(),
        phone: phone.trim(),
        amount: Number(amount) || 0,
        source,
        stage,
        priority,
        assignedEmployeeId: assignedEmployeeId || undefined,
        assignedEmployeeName: assignedMember?.displayName || undefined,
        nextFollowUpDateIso: nextFollowUpDateIso || undefined,
        notes: notes.trim(),
      });

      notify('info', 'Lead Created', `Added ${title} (${partyName}) to CRM pipeline.`);
      onSuccess(leadId);
      onClose();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-950/60 sticky top-0 z-10">
          <div>
            <h3 className="text-base font-semibold text-white flex items-center gap-2">
              <Building className="w-4 h-4 text-emerald-400" />
              <span>Create New CRM Opportunity / Lead</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Add prospect, estimated deal value, sales owner, and optional initial follow-up.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">
                Deal / Opportunity Title <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 50-Seat Enterprise ERP Contract"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Prospect / Organization Name <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder="e.g. Tata Consultancy Services"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Estimated Value (₹ INR)</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Contact Email</label>
              <input
                type="email"
                value={partyEmail}
                onChange={(e) => setPartyEmail(e.target.value)}
                placeholder="prospect@company.com"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Contact Phone / WhatsApp</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Lead Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              >
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Initial Stage</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              >
                {LEAD_STAGES.filter((s) => s !== 'Closed Won' && s !== 'Closed Lost').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
                <option value="urgent">Urgent Deal</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Assigned Sales Rep</label>
              <select
                value={assignedEmployeeId}
                onChange={(e) => setAssignedEmployeeId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="">— Unassigned —</option>
                {members.map((m) => (
                  <option key={m.memberId} value={m.memberId}>
                    {m.displayName} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 p-3 bg-slate-950/70 border border-slate-800/80 rounded-lg space-y-3">
              <div className="flex items-center gap-2 text-slate-200 font-medium">
                <Calendar className="w-4 h-4 text-sky-400" />
                <span>Schedule First Follow-Up (Optional)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 text-[11px] mb-1">Follow-up Target Date</label>
                  <input
                    type="date"
                    value={nextFollowUpDateIso}
                    onChange={(e) => setNextFollowUpDateIso(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">Deal Notes & Requirements</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Product interest, budget approvals, client pain points..."
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs text-slate-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Lead</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  lead: WorkspaceRecord;
  members: WorkspaceMember[];
  securityContext: TenantSecurityContext;
  notify: (tone: 'info' | 'warning' | 'error', title: string, message: string) => void;
  notifyError: (err: unknown) => void;
}

export const EditLeadModal: React.FC<EditLeadModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  lead,
  members,
  securityContext,
  notify,
  notifyError,
}) => {
  const [title, setTitle] = useState(lead.title || '');
  const [partyName, setPartyName] = useState(lead.partyName || '');
  const [partyEmail, setPartyEmail] = useState(lead.partyEmail || '');
  const [phone, setPhone] = useState(() => {
    const match = lead.subtitle?.match(/Tel:\s*([^·]+)/);
    return match ? match[1].trim() : '';
  });
  const [amount, setAmount] = useState(String(lead.amount || 0));
  const [source, setSource] = useState(lead.category || 'Inbound Website');
  const [stage, setStage] = useState(lead.status || 'New Inquiry');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>(
    (lead.priority as any) || 'medium'
  );
  const [assignedEmployeeId, setAssignedEmployeeId] = useState(lead.referenceCode || '');
  const [notes, setNotes] = useState(lead.notes || '');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const assignedMember = members.find((m) => m.memberId === assignedEmployeeId);
      await updateLeadDetails(securityContext, lead.recordId, {
        title: title.trim(),
        partyName: partyName.trim(),
        partyEmail: partyEmail.trim(),
        phone: phone.trim(),
        amount: Number(amount) || 0,
        source,
        stage,
        priority,
        assignedEmployeeId: assignedEmployeeId || undefined,
        assignedEmployeeName: assignedMember?.displayName || undefined,
        notes: notes.trim(),
      });

      notify('info', 'Lead Updated', `Updated details for ${lead.code} (${title}).`);
      onSuccess();
      onClose();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-950/60 sticky top-0 z-10">
          <div>
            <h3 className="text-base font-semibold text-white flex items-center gap-2">
              <Edit2 className="w-4 h-4 text-sky-400" />
              <span>Edit Lead: {lead.code}</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Update prospect contact, deal pipeline values, and assigned sales owner.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">Deal Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Prospect / Organization</label>
              <input
                type="text"
                required
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Estimated Value (₹ INR)</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Contact Email</label>
              <input
                type="email"
                value={partyEmail}
                onChange={(e) => setPartyEmail(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Phone / WhatsApp</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Lead Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              >
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Pipeline Stage</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              >
                {LEAD_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              >
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
                <option value="urgent">Urgent Deal</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Assigned Sales Rep</label>
              <select
                value={assignedEmployeeId}
                onChange={(e) => setAssignedEmployeeId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              >
                <option value="">— Unassigned —</option>
                {members.map((m) => (
                  <option key={m.memberId} value={m.memberId}>
                    {m.displayName} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-300 font-medium mb-1">Notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs text-slate-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ScheduleFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (fupId: string) => void;
  lead: WorkspaceRecord;
  members: WorkspaceMember[];
  securityContext: TenantSecurityContext;
  notify: (tone: 'info' | 'warning' | 'error', title: string, message: string) => void;
  notifyError: (err: unknown) => void;
}

export const ScheduleFollowUpModal: React.FC<ScheduleFollowUpModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  lead,
  members,
  securityContext,
  notify,
  notifyError,
}) => {
  const tomorrow = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }, []);

  const [dateIso, setDateIso] = useState(tomorrow);
  const [assignedEmployeeId, setAssignedEmployeeId] = useState(lead.referenceCode || '');
  const [notes, setNotes] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('high');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateIso) {
      notify('warning', 'Date Required', 'Please select a follow-up target date.');
      return;
    }
    if (!notes.trim()) {
      notify('warning', 'Notes Required', 'Please enter follow-up objective or agenda notes.');
      return;
    }

    setSubmitting(true);
    try {
      const assignedMember = members.find((m) => m.memberId === assignedEmployeeId);
      const fupId = await scheduleLeadFollowUp(securityContext, {
        leadId: lead.recordId,
        leadTitle: lead.title,
        nextFollowUpDateIso: dateIso,
        assignedEmployeeId: assignedEmployeeId || undefined,
        assignedEmployeeName: assignedMember?.displayName || undefined,
        priority,
        notes: notes.trim(),
      });

      notify(
        'info',
        'Follow-Up Scheduled',
        `Follow-up scheduled for ${dateIso} linked to lead ${lead.code}.`
      );
      onSuccess(fupId);
      onClose();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full shadow-2xl flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950/60">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-400" />
              <span>Schedule Follow-Up for {lead.code}</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">{lead.title} · {lead.partyName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 font-medium mb-1">
              Follow-Up Target Date <span className="text-rose-400">*</span>
            </label>
            <input
              type="date"
              required
              value={dateIso}
              onChange={(e) => setDateIso(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white font-mono focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Assign Follow-Up To</label>
            <select
              value={assignedEmployeeId}
              onChange={(e) => setAssignedEmployeeId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-amber-500"
            >
              <option value="">— Current User / Unassigned —</option>
              {members.map((m) => (
                <option key={m.memberId} value={m.memberId}>
                  {m.displayName} ({m.role})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as any)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-amber-500"
            >
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">
              Discussion Agenda / Notes <span className="text-rose-400">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Call client CFO to discuss quotation discount and sign-off SLA..."
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3 py-1.5 text-xs text-slate-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Scheduling...</span>
                </>
              ) : (
                <>
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Schedule Task</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface CompleteFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  lead: WorkspaceRecord;
  followUp: WorkspaceRecord;
  securityContext: TenantSecurityContext;
  notify: (tone: 'info' | 'warning' | 'error', title: string, message: string) => void;
  notifyError: (err: unknown) => void;
}

export const CompleteFollowUpModal: React.FC<CompleteFollowUpModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  lead,
  followUp,
  securityContext,
  notify,
  notifyError,
}) => {
  const [outcomeNotes, setOutcomeNotes] = useState('');
  const [advanceStageTo, setAdvanceStageTo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcomeNotes.trim()) {
      notify('warning', 'Notes Required', 'Please enter call or meeting outcome notes.');
      return;
    }

    setSubmitting(true);
    try {
      await completeLeadFollowUp(securityContext, {
        followUpId: followUp.recordId,
        leadId: lead.recordId,
        outcomeNotes: outcomeNotes.trim(),
        advanceStageTo: advanceStageTo || undefined,
      });

      notify(
        'info',
        'Follow-Up Completed',
        `Follow-up marked completed. Recorded outcome in lead activity history.`
      );
      onSuccess();
      onClose();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full shadow-2xl flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950/60">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>Complete Follow-Up ({followUp.code})</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">{followUp.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div className="p-2.5 bg-slate-950 border border-slate-800 rounded text-slate-300">
            <div className="text-[10px] text-slate-500 font-mono uppercase">Original Agenda:</div>
            <div className="mt-0.5 text-xs">{followUp.notes || 'Routine follow-up call'}</div>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">
              Outcome & Client Response <span className="text-rose-400">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={outcomeNotes}
              onChange={(e) => setOutcomeNotes(e.target.value)}
              placeholder="e.g. Client agreed on technical scope. Requested revised GST quotation with 5% annual AMC discount."
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">
              Advance Lead Pipeline Stage (Optional)
            </label>
            <select
              value={advanceStageTo}
              onChange={(e) => setAdvanceStageTo(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-white focus:outline-none focus:border-emerald-500"
            >
              <option value="">— Keep Current Stage ({lead.status}) —</option>
              {LEAD_STAGES.filter((s) => s !== lead.status).map((s) => (
                <option key={s} value={s}>
                  Advance to: {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3 py-1.5 text-xs text-slate-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Record & Complete</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface LeadDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lead: WorkspaceRecord | null;
  records: WorkspaceRecord[];
  auditLogs: AuditLog[];
  members: WorkspaceMember[];
  securityContext: TenantSecurityContext;
  canWrite: boolean;
  onEditLead: () => void;
  onScheduleFollowUp: () => void;
  onCompleteFollowUp: (followUp: WorkspaceRecord) => void;
  onConvertToCustomer: (lead: WorkspaceRecord) => void;
  onUpdateStage: (newStage: string) => Promise<void>;
}

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({
  isOpen,
  onClose,
  lead,
  records,
  auditLogs,
  members,
  securityContext,
  canWrite,
  onEditLead,
  onScheduleFollowUp,
  onCompleteFollowUp,
  onConvertToCustomer,
  onUpdateStage,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'followups' | 'history'>('overview');
  const [advancingStage, setAdvancingStage] = useState(false);

  if (!isOpen || !lead) return null;

  // Retrieve all follow-up tasks linked to this lead
  const leadFollowUps = records.filter(
    (r) => r.module === 'task' && r.referenceCode === lead.recordId
  );

  // Retrieve persistent chronological activity timeline
  const timelineEvents = getLeadActivityTimeline(lead, records, auditLogs);

  const today = new Date().toISOString().slice(0, 10);
  const pendingFollowUps = leadFollowUps.filter(
    (f) => f.status !== 'Completed' && f.status !== 'Done'
  );
  const completedFollowUps = leadFollowUps.filter(
    (f) => f.status === 'Completed' || f.status === 'Done'
  );

  const assignedMember = members.find((m) => m.memberId === lead.referenceCode);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-2xl bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-800 bg-slate-950/70 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 bg-slate-800 text-sky-400 rounded">
                {lead.code}
              </span>
              <StatusBadge status={lead.status} />
              <span className="text-[11px] font-mono uppercase px-2 py-0.5 bg-slate-800/80 text-slate-400 rounded">
                {lead.priority} priority
              </span>
            </div>
            <h2 className="text-base font-bold text-white">{lead.title}</h2>
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Building className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-medium text-white">{lead.partyName || 'Unknown Prospect'}</span>
              {lead.subtitle && (
                <span className="text-slate-500 font-normal">· {lead.subtitle}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canWrite && (
              <button
                type="button"
                onClick={onEditLead}
                className="p-1.5 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded transition-colors"
                title="Edit Lead"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Quick Action Bar */}
        <div className="px-5 py-3 border-b border-slate-800/80 bg-slate-900/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-medium">Stage:</span>
            <select
              aria-label="Advance pipeline stage"
              value={lead.status}
              disabled={!canWrite || advancingStage || lead.status === 'Closed Won'}
              onChange={async (e) => {
                setAdvancingStage(true);
                try {
                  await onUpdateStage(e.target.value);
                } finally {
                  setAdvancingStage(false);
                }
              }}
              className="bg-slate-950 border border-slate-800 hover:border-slate-700 text-xs text-emerald-400 font-semibold rounded px-2.5 py-1 focus:outline-none"
            >
              {LEAD_STAGES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            {canWrite && (
              <button
                type="button"
                onClick={onScheduleFollowUp}
                className="px-3 py-1 text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>+ Follow-Up</span>
              </button>
            )}

            {canWrite && lead.status !== 'Closed Won' && (
              <button
                type="button"
                onClick={() => onConvertToCustomer(lead)}
                className="px-3 py-1 text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Convert to Customer</span>
              </button>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 px-5 bg-slate-950/40 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`py-3 px-3 font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'border-emerald-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Deal Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('followups')}
            className={`py-3 px-3 font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'followups'
                ? 'border-emerald-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>Follow-Ups & Tasks</span>
            {pendingFollowUps.length > 0 && (
              <span className="px-1.5 py-0.2 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-full text-[10px] font-mono">
                {pendingFollowUps.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-3 px-3 font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'history'
                ? 'border-emerald-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Activity History & Audit</span>
            <span className="px-1.5 py-0.2 bg-slate-800 text-slate-300 rounded-full text-[10px] font-mono">
              {timelineEvents.length}
            </span>
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Financial Metrics */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-[11px] text-slate-400 font-mono">Deal Value</div>
                  <div className="text-lg font-bold text-white font-mono mt-0.5">
                    ₹{lead.amount.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">Expected Pipeline Revenue</div>
                </div>

                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
                  <div className="text-[11px] text-slate-400 font-mono">Target Date</div>
                  <div className="text-sm font-semibold text-white font-mono mt-0.5">
                    {formatIndianDate(lead.dateIso)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {lead.dateIso < today ? (
                      <span className="text-rose-400">Past target date</span>
                    ) : (
                      'Active pipeline window'
                    )}
                  </div>
                </div>
              </div>

              {/* Contact Details */}
              <div className="p-4 bg-slate-950/40 border border-slate-800 rounded-lg space-y-3">
                <div className="text-xs font-semibold text-slate-200 uppercase tracking-wide font-mono">
                  Prospect & Contact Profile
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-300">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Primary Contact</span>
                    <span className="font-medium text-white">{lead.partyName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Email</span>
                    {lead.partyEmail ? (
                      <a
                        href={`mailto:${lead.partyEmail}`}
                        className="text-sky-400 hover:underline font-mono inline-flex items-center gap-1"
                      >
                        <Mail className="w-3 h-3" />
                        <span>{lead.partyEmail}</span>
                      </a>
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Assigned Sales Rep</span>
                    <span className="text-white">
                      {assignedMember ? `${assignedMember.displayName} (${assignedMember.role})` : 'Unassigned'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Lead Source / Category</span>
                    <span className="text-white">{lead.category || 'Direct Inbound'}</span>
                  </div>
                </div>
              </div>

              {/* Deal Notes */}
              <div className="p-4 bg-slate-950/40 border border-slate-800 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-slate-200 uppercase tracking-wide font-mono">
                  Deal Notes & Requirement History
                </div>
                <div className="text-slate-300 leading-relaxed whitespace-pre-wrap font-sans bg-slate-900/60 p-3 rounded border border-slate-800/80">
                  {lead.notes || 'No specific notes recorded for this deal.'}
                </div>
              </div>

              {/* Linked Customer (if converted) */}
              {lead.status === 'Closed Won' && lead.referenceCode && (
                <div className="p-3 bg-emerald-950/30 border border-emerald-500/30 rounded-lg flex items-center gap-3">
                  <UserCheck className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-emerald-300">
                      Converted to Customer Account
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Linked Account Reference: {lead.referenceCode}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'followups' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">
                  Scheduled Follow-Ups ({leadFollowUps.length})
                </span>
                {canWrite && (
                  <button
                    type="button"
                    onClick={onScheduleFollowUp}
                    className="px-2.5 py-1 text-xs font-medium bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded inline-flex items-center gap-1 hover:bg-amber-500/30 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Schedule Follow-Up</span>
                  </button>
                )}
              </div>

              {leadFollowUps.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-slate-800 rounded-lg space-y-2">
                  <Calendar className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-slate-400">No follow-ups scheduled for this lead yet.</p>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={onScheduleFollowUp}
                      className="text-xs text-amber-400 hover:underline"
                    >
                      Schedule the first follow-up call or meeting
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Pending Follow-ups */}
                  {pendingFollowUps.map((fup) => {
                    const isOverdue = fup.dateIso < today;
                    const isDueToday = fup.dateIso === today;

                    return (
                      <div
                        key={fup.recordId}
                        className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isOverdue
                            ? 'bg-rose-950/20 border-rose-500/40'
                            : isDueToday
                            ? 'bg-amber-950/20 border-amber-500/40'
                            : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-white">
                              {fup.code}
                            </span>
                            {isOverdue && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono bg-rose-500/20 text-rose-300 border border-rose-500/40 rounded">
                                OVERDUE
                              </span>
                            )}
                            {isDueToday && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded">
                                DUE TODAY
                              </span>
                            )}
                            {!isOverdue && !isDueToday && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono bg-sky-500/20 text-sky-300 border border-sky-500/40 rounded">
                                UPCOMING
                              </span>
                            )}
                            <span className="text-[11px] text-slate-400 font-mono">
                              {formatIndianDate(fup.dateIso)}
                            </span>
                          </div>
                          <div className="text-white font-medium text-xs">{fup.title}</div>
                          {fup.notes && (
                            <div className="text-slate-400 text-[11px] leading-relaxed">
                              {fup.notes}
                            </div>
                          )}
                          {fup.partyName && (
                            <div className="text-slate-500 text-[10px]">
                              Assigned to: {fup.partyName}
                            </div>
                          )}
                        </div>

                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => onCompleteFollowUp(fup)}
                            className="px-3 py-1 text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded inline-flex items-center gap-1 self-start sm:self-center cursor-pointer transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Complete</span>
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {/* Completed Follow-ups */}
                  {completedFollowUps.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <div className="text-[11px] font-mono uppercase text-slate-500 tracking-wider">
                        Completed Follow-ups ({completedFollowUps.length})
                      </div>
                      {completedFollowUps.map((fup) => (
                        <div
                          key={fup.recordId}
                          className="p-3 bg-slate-950/50 border border-slate-800/80 rounded-lg space-y-1 opacity-75"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                              <span className="font-mono text-xs text-white">{fup.code}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.2 bg-emerald-500/10 text-emerald-400 rounded">
                                Completed
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {formatIndianDate(fup.dateIso)}
                            </span>
                          </div>
                          <div className="text-slate-300 text-xs">{fup.title}</div>
                          {fup.notes && (
                            <div className="text-slate-400 text-[11px] italic">
                              Outcome: {fup.notes}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-400">
                Persistent audit history for this lead. Every change, stage update, follow-up, and conversion is cryptographically recorded in the workspace audit log.
              </div>

              {timelineEvents.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-slate-800 rounded-lg text-slate-500">
                  No activity logs recorded yet.
                </div>
              ) : (
                <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-800">
                  {timelineEvents.map((evt) => (
                    <div key={evt.id} className="relative group">
                      {/* Timeline dot */}
                      <div
                        className={`absolute -left-6 top-1.5 w-4 h-4 rounded-full border-2 border-slate-900 flex items-center justify-center ${
                          evt.badgeColor === 'emerald'
                            ? 'bg-emerald-500'
                            : evt.badgeColor === 'purple'
                            ? 'bg-purple-500'
                            : evt.badgeColor === 'amber'
                            ? 'bg-amber-500'
                            : evt.badgeColor === 'sky'
                            ? 'bg-sky-500'
                            : 'bg-slate-500'
                        }`}
                      />

                      <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-mono rounded font-semibold uppercase ${
                              evt.badgeColor === 'emerald'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : evt.badgeColor === 'purple'
                                ? 'bg-purple-500/20 text-purple-300'
                                : evt.badgeColor === 'amber'
                                ? 'bg-amber-500/20 text-amber-300'
                                : evt.badgeColor === 'sky'
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {evt.badge}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {formatIndianDateTime(evt.timestampIso)}
                          </span>
                        </div>

                        <div className="text-xs font-medium text-white">{evt.title}</div>
                        {evt.description && (
                          <div className="text-[11px] text-slate-400 leading-relaxed">
                            {evt.description}
                          </div>
                        )}
                        {evt.actorEmail && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            Actor: {evt.actorEmail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
