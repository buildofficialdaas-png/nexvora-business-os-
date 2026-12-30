import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  HelpCircle,
  Mail,
  Shield,
  X,
} from 'lucide-react';
import { NexvoraLogo } from './ui/NexvoraLogo';

export type LegalTabType = 'privacy' | 'terms' | 'support';

interface LegalPoliciesModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: LegalTabType;
}

export const LegalPoliciesModal: React.FC<LegalPoliciesModalProps> = ({
  open,
  onClose,
  initialTab = 'terms',
}) => {
  const [activeTab, setActiveTab] = useState<LegalTabType>(initialTab);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="max-w-2xl w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-5 shadow-2xl flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <NexvoraLogo size="md" variant="mark" className="shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">
                  Legal Policies & Transparency Center
                </h2>
                <span className="font-brand font-bold text-xs" style={{ color: '#00d492' }}>
                  NEXVORA
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Verified terms, operational privacy disclosures, and official support contacts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('terms')}
            className={`flex-1 py-1.5 px-3 text-xs font-mono font-medium rounded transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'terms'
                ? 'bg-slate-800 text-emerald-400 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Terms of Service</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('privacy')}
            className={`flex-1 py-1.5 px-3 text-xs font-mono font-medium rounded transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'privacy'
                ? 'bg-slate-800 text-emerald-400 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Privacy Policy</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('support')}
            className={`flex-1 py-1.5 px-3 text-xs font-mono font-medium rounded transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'support'
                ? 'bg-slate-800 text-emerald-400 font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Support & Contact</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs text-slate-300 leading-relaxed font-sans">
          {activeTab === 'terms' && (
            <div className="space-y-3.5">
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  1. Evaluation Free Trial & Subscription Plans
                </span>
                <p className="text-slate-400">
                  New eligible business workspaces receive an initial 20-day evaluation trial with unrestricted operational access across all ERP modules. Following evaluation, workspaces transition to selected V1 plans:
                </p>
                <ul className="mt-2 space-y-1 list-disc list-inside text-slate-300 font-mono text-[11px]">
                  <li>Starter: ₹389 / 1 mo · ₹1,989 / 6 mos (Save ₹345) · ₹3,890 / 12 mos (Save ₹778)</li>
                  <li>Growth: ₹899 / 1 mo · ₹4,899 / 6 mos (Save ₹495) · ₹8,990 / 12 mos (Save ₹1,798)</li>
                  <li>Enterprise: ₹1,999 / 1 mo · ₹9,989 / 6 mos (Save ₹1,005) · ₹19,989 / 12 mos (Save ₹3,999)</li>
                </ul>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  2. Non-Destructive Safe Read-Only Policy
                </span>
                <p className="text-slate-400">
                  Upon trial expiry or subscription suspension, tenant records are NEVER deleted or held hostage. Workspaces enter safe Read-Only mode where historical ledger entries, invoices, customers, and audit trails remain viewable and exportable. Write operations resume when the workspace owner renews an active plan.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  3. Multi-Tenant Isolation & Least-Privilege Governance
                </span>
                <p className="text-slate-400">
                  Each business workspace is partitioned in Firestore subcollections. Workspace owners are responsible for designating appropriate least-privilege roles (Admin, Manager, Staff, Viewer) to team operators. Primary owner role cannot be transferred without explicit authorization.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-3.5">
              <div className="p-3 bg-amber-950/20 border border-amber-800/40 rounded-lg text-amber-200">
                <div className="flex items-center gap-1.5 font-semibold text-amber-300 mb-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Compliance Transparency Notice</span>
                </div>
                <p className="text-[11px] text-amber-300/90">
                  No false regulatory certifications are claimed. While NEXVORA implements zero-trust architecture, encrypted transit (TLS 1.3), and Google Cloud Firestore isolation, HIPAA, SOC2 Type II, or FedRAMP compliance depend on customer infrastructure deployment.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  1. Information We Collect & Store
                </span>
                <p className="text-slate-400">
                  NEXVORA collects operator authentication metadata (email, verified phone number, Firebase UID), tenant profile information (GSTIN, legal entity name, billing address), commercial ERP transactional records (invoices, purchase orders, inventory counts, employee rosters, journal entries), and immutable platform security logs. All data belongs exclusively to the tenant workspace.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  2. Third-Party Infrastructure & Cloud Sub-Processors
                </span>
                <p className="text-slate-400">
                  To provide secure enterprise services, NEXVORA utilizes strictly verified cloud sub-processors under Google Cloud enterprise data protection agreements:
                </p>
                <ul className="mt-2 space-y-1 list-disc list-inside text-slate-300 font-mono text-[11px]">
                  <li><strong>Google Cloud Firestore:</strong> Encrypted persistent document storage located in the Asia Southeast region (<code className="text-emerald-400">asia-southeast1</code>).</li>
                  <li><strong>Firebase Authentication:</strong> Manages cryptographically signed JWT credentials, phone SMS OTP dispatch, and OAuth identity tokens.</li>
                  <li><strong>Google Cloud Run:</strong> Secure serverless runtime executing backend business logic and zero-trust authorization barriers.</li>
                  <li><strong>Google Gemini AI API:</strong> Processes natural language business prompts strictly via server-side proxy (<code className="text-emerald-400">@google/genai</code>). Prompts are ephemeral and never utilized to train public foundation models.</li>
                </ul>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  3. Zero-Knowledge AI Privacy Boundary
                </span>
                <p className="text-slate-400">
                  Client browser sessions never handle or expose Gemini API keys. All AI-assisted queries are authenticated through server-side JWT verification, grounded only in authorized tenant workspace records, and subject to an enforced daily token quota (50,000 tokens/day).
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  4. Cookies, Service Workers & Local Storage
                </span>
                <p className="text-slate-400">
                  We use browser session tokens and LocalStorage strictly for identity preservation, tenant workspace selection, and notification preferences. Our offline Service Worker caches only static public application shell assets (icons, stylesheets, scripts) and is strictly prohibited from caching authenticated API responses or financial records. No third-party tracking or behavioral advertising cookies are used.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  5. Account & Data Deletion Rights
                </span>
                <p className="text-slate-400">
                  Users maintain the right to delete their operator profile and revoke associated authentication credentials at any time. You can initiate self-service deactivation under <strong className="text-slate-200">System &amp; Boundaries &gt; Danger Zone</strong>, or submit an external request at our dedicated public portal: <a href="/delete-account" target="_blank" rel="noopener noreferrer" className="text-emerald-400 underline font-mono">/delete-account</a>. Requests submitted via email to <code className="text-slate-300">build.official.daas@gmail.com</code> are verified and completed within 7 business days.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="font-semibold text-white block mb-1">
                  6. Statutory Audit Retention & Children&apos;s Privacy
                </span>
                <p className="text-slate-400">
                  Per statutory compliance obligations under Section 128 of the Companies Act, 2013, and GST regulations, financial ledgers, tax invoices, and audit logs created by enterprise workspaces are maintained for statutory record-keeping periods to protect businesses from audit liability. NEXVORA is commercial B2B software designed exclusively for enterprise operators and is not directed to individuals under 18 years of age.
                </p>
                <div className="mt-2 text-[10px] font-mono text-slate-500">
                  Policy Version: V1.2 · Effective Date: November 2, 2026
                </div>
              </div>
            </div>
          )}

          {activeTab === 'support' && (
            <div className="space-y-3.5">
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-2">
                <span className="font-semibold text-white block">
                  Official Support & Engineering Contacts
                </span>
                <div className="flex items-center gap-2 text-slate-300 font-mono text-xs">
                  <Mail className="w-4 h-4 text-emerald-400" />
                  <span>build.official.daas@gmail.com</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  For assistance with workspace provisioning, account linking, or subscription queries, email the engineering team. Standard responses are delivered within 1 business day.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-2">
                <span className="font-semibold text-white block">
                  Issue Escalation & Bug Disclosures
                </span>
                <p className="text-slate-400 text-[11px]">
                  Security vulnerabilities or tenant isolation queries should be reported with detailed reproduction steps to our contact email. Critical security concerns receive priority triage.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg flex items-center justify-between text-[11px]">
                <span className="text-slate-400">System Version</span>
                <span className="font-mono text-emerald-400 font-semibold">NEXVORA V1.0 Production Candidate</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-xs text-slate-400">
          <span className="font-mono text-[11px]">NEXVORA Multi-Tenant SaaS Platform</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 font-semibold text-xs bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
