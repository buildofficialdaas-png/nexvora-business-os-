import type { RecordModuleType } from '../types/domain';
import type { AdaptiveTerminology } from '../config/businessTypes';

export interface AiCreationProposal {
  type: 'suggest_create_form';
  module: RecordModuleType;
  title: string;
  partyName: string;
  amount: number | null;
  taxAmount: number | null;
  quantity: number;
  requiresReview: true;
  summary: string;
}

export interface AiWorkflowGuidance {
  type: 'workflow_guidance';
  module: 'payment_settlement';
  title: string;
  summary: string;
  guidance: string;
  requiresReview: false;
}

export type AiActionProposalPayload = AiCreationProposal | AiWorkflowGuidance;

export interface ModuleFormConfig {
  module: RecordModuleType;
  label: string;
  codePrefix: string;
  defaultStatus: string;
  amountLabel: string;
  taxLabel: string;
  qtyLabel: string;
  partyLabel: string;
}

/**
 * Extracts a numeric financial amount from a user prompt if explicitly stated.
 * Returns null if no amount is present. Never substitutes a dummy placeholder amount.
 */
export function extractAmountFromPrompt(prompt: string): number | null {
  const clean = prompt.replace(/,/g, '');

  // Pattern 1: Currency prefix followed by number: e.g. "₹45000", "rs. 12500", "inr 5000"
  const prefixMatch = clean.match(/(?:rs\.?|inr|₹)\s*(\d+(?:\.\d+)?)/i);
  if (prefixMatch && prefixMatch[1]) {
    const val = parseFloat(prefixMatch[1]);
    if (!isNaN(val) && val >= 0) return Math.round(val * 100) / 100;
  }

  // Pattern 2: Number followed by currency suffix: e.g. "45000 rupees", "15000 inr", "2500 rs"
  const suffixMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupees|inr|₹)/i);
  if (suffixMatch && suffixMatch[1]) {
    const val = parseFloat(suffixMatch[1]);
    if (!isNaN(val) && val >= 0) return Math.round(val * 100) / 100;
  }

  // Pattern 3: Explicit value / amount keyword: e.g. "amount 3500", "price of 1200", "worth 500"
  const keywordMatch = clean.match(
    /(?:amount|price|value|cost|total|worth)\s*(?:of|is|:)?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)/i
  );
  if (keywordMatch && keywordMatch[1]) {
    const val = parseFloat(keywordMatch[1]);
    if (!isNaN(val) && val >= 0) return Math.round(val * 100) / 100;
  }

  // Pattern 4: "for/of <number>" standalone: e.g. "invoice for 18000", "invoice of 25000"
  const prepMatch = clean.match(/\b(?:for|of)\s+(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)(?:\s|$|\.)/i);
  if (prepMatch && prepMatch[1]) {
    const val = parseFloat(prepMatch[1]);
    if (!isNaN(val) && val >= 0) return Math.round(val * 100) / 100;
  }

  // Pattern 5: Bare number following module intent: e.g. "invoice 50000", "bill 25000", "quote 12000"
  const bareMatch = clean.match(
    /\b(?:invoice|bill|quote|quotation|salary)\s+(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)(?:\s|$|\.)/i
  );
  if (bareMatch && bareMatch[1]) {
    const val = parseFloat(bareMatch[1]);
    if (!isNaN(val) && val >= 0) return Math.round(val * 100) / 100;
  }

  return null;
}

/**
 * Extracts counterparty / client / vendor name if explicitly present in prompt.
 * Returns empty string if not mentioned. Never substitutes a dummy placeholder name.
 */
export function extractPartyFromPrompt(prompt: string): string {
  // Pattern A: "for/to <party>" after amount or preposition, e.g. "invoice of 25000 for Tata Motors"
  const partyAfterAmt = prompt.match(
    /\b(?:for|to|customer|client|vendor|supplier|party)\s+([A-Za-z0-9&.'\-]+(?:\s+[A-Za-z0-9&.'\-]+)*?)(?=\s+(?:for\b|with\b|at\b|price\b|cost\b|amount\b|worth\b|rs\.?\b|inr\b|rupees\b|₹|\d|$))/i
  );

  let candidate = '';
  if (partyAfterAmt && partyAfterAmt[1] && !/^\d/.test(partyAfterAmt[1].trim())) {
    candidate = partyAfterAmt[1].trim();
  } else {
    // Pattern B: Look for "for <party>" anywhere where candidate doesn't start with a number
    const allMatches = Array.from(
      prompt.matchAll(/\b(?:for|to|customer|client|vendor|supplier|party)\s+([A-Za-z][A-Za-z0-9&.'\-]+(?:\s+[A-Za-z0-9&.'\-]+)*)/gi)
    );
    for (const m of allMatches) {
      if (m && m[1]) {
        const text = m[1].replace(/\s+(?:for|with|at|and|of|rs|inr|rupees|\d).*$/i, '').trim();
        if (text && !/^\d/.test(text)) {
          candidate = text;
          break;
        }
      }
    }
  }

  // Strip trailing noise words or prepositions
  candidate = candidate.replace(/\s+(?:for|with|at|and|of)$/i, '').trim();

  if (candidate) {
    const lower = candidate.toLowerCase();
    const reservedWords = [
      'create',
      'an',
      'a',
      'the',
      'invoice',
      'bill',
      'customer',
      'payment',
      'product',
      'employee',
      'new',
      'item',
      'stock',
      'all',
      'each',
      'month',
    ];
    if (reservedWords.includes(lower)) return '';
    if (/^\d/.test(candidate)) return '';
    if (candidate.length >= 2 && candidate.length <= 80) {
      return candidate;
    }
  }

  return '';
}

/**
 * Extracts an item title / description if explicitly present.
 */
export function extractTitleFromPrompt(prompt: string, module: RecordModuleType, party: string): string {
  if (module === 'product') {
    const productMatch = prompt.match(
      /\b(?:product|item|sku)\s+([A-Za-z0-9&.'\-]+(?:\s+[A-Za-z0-9&.'\-]+)*?)(?=\s+(?:with\b|at\b|price\b|cost\b|amount\b|worth\b|rs\.?\b|inr\b|rupees\b|₹|\d|$))/i
    );
    if (productMatch && productMatch[1]) {
      const candidate = productMatch[1].trim();
      const lower = candidate.toLowerCase();
      if (!['new', 'a', 'an', 'the', 'with', 'at', 'for'].includes(lower)) {
        return candidate;
      }
    }
    return '';
  }

  if (module === 'customer') {
    return party || '';
  }

  if (module === 'invoice') {
    return party ? `Tax Invoice — ${party}` : 'Tax Invoice (Draft)';
  }

  if (module === 'quotation') {
    return party ? `Quotation — ${party}` : 'Commercial Quotation';
  }

  if (module === 'employee') {
    return party || '';
  }

  return '';
}

/**
 * Evaluates user prompt to determine if it is a creation request or workflow guidance.
 * NEVER returns hardcoded dummy amounts or counterparties.
 */
export function parseAiCreationIntent(rawPrompt: string): AiActionProposalPayload | null {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();

  // 1. Payment & Settlement Requests must NEVER create a new invoice or record.
  // Explain the safe existing payment settlement workflow instead.
  if (
    lower.includes('payment') ||
    lower.includes('settle') ||
    lower.includes('receipt') ||
    lower.includes('bill payment')
  ) {
    return {
      type: 'workflow_guidance',
      module: 'payment_settlement',
      title: 'Payment Settlement Workflow',
      summary:
        'Payment settlements cannot be created as new standalone records. In Nexvora ERP, payments must be recorded directly against an existing unpaid Invoice (AR) or Vendor Bill (AP) to maintain double-entry ledger balance.',
      guidance:
        'Navigate to the Invoicing section to record payment on an unpaid customer invoice, or Purchasing to pay a vendor bill.',
      requiresReview: false,
    };
  }

  // 2. Creation intent detection
  const isCreationIntent =
    lower.includes('create') ||
    lower.includes('add') ||
    lower.includes('new') ||
    lower.includes('issue') ||
    lower.includes('generate') ||
    lower.includes('draft');

  if (!isCreationIntent) return null;

  let targetModule: RecordModuleType | null = null;
  if (lower.includes('invoice') || lower.includes('tax bill')) {
    targetModule = 'invoice';
  } else if (lower.includes('customer') || lower.includes('client')) {
    targetModule = 'customer';
  } else if (lower.includes('lead') || lower.includes('deal')) {
    targetModule = 'lead';
  } else if (lower.includes('quote') || lower.includes('quotation') || lower.includes('estimate')) {
    targetModule = 'quotation';
  } else if (
    lower.includes('product') ||
    lower.includes('item') ||
    lower.includes('sku') ||
    lower.includes('catalog')
  ) {
    targetModule = 'product';
  } else if (
    lower.includes('employee') ||
    lower.includes('staff') ||
    lower.includes('worker') ||
    lower.includes('team member')
  ) {
    targetModule = 'employee';
  } else if (lower.includes('vendor') || lower.includes('supplier')) {
    targetModule = 'vendor';
  } else if (lower.includes('expense')) {
    targetModule = 'expense';
  } else if (lower.includes('task') || lower.includes('todo')) {
    targetModule = 'task';
  } else if (lower.includes('attendance') || lower.includes('roster')) {
    targetModule = 'attendance';
  }

  if (!targetModule) return null;

  const extractedAmount = extractAmountFromPrompt(prompt);
  const extractedParty = extractPartyFromPrompt(prompt);
  const extractedTitle = extractTitleFromPrompt(prompt, targetModule, extractedParty);
  const extractedTax =
    extractedAmount !== null && (targetModule === 'invoice' || targetModule === 'quotation')
      ? Math.round(extractedAmount * 0.18 * 100) / 100
      : null;

  return {
    type: 'suggest_create_form',
    module: targetModule,
    title: extractedTitle,
    partyName: extractedParty,
    amount: extractedAmount,
    taxAmount: extractedTax,
    quantity: 1,
    requiresReview: true,
    summary:
      extractedAmount !== null
        ? `Pre-fill ${targetModule} form with user-specified amount (${extractedAmount}) and party for operator review.`
        : `Pre-fill ${targetModule} form. Please complete required amounts and fields in the verified creation form.`,
  };
}

/**
 * Returns complete UI creation configuration for any ERP module so that
 * the standard creation modal can be used safely and seamlessly across all tabs.
 */
export function getModuleFormConfig(
  module: RecordModuleType,
  terminology: AdaptiveTerminology
): ModuleFormConfig {
  switch (module) {
    case 'customer':
      return {
        module: 'customer',
        label: terminology.customerEntity || 'Customer',
        codePrefix: 'CUST',
        defaultStatus: 'Active',
        amountLabel: 'Lifetime Value',
        taxLabel: 'Credit Limit',
        qtyLabel: 'Active Contracts',
        partyLabel: 'Primary Contact Person',
      };
    case 'product':
      return {
        module: 'product',
        label: terminology.catalogEntity || 'Product SKU',
        codePrefix: 'SKU',
        defaultStatus: 'Active',
        amountLabel: 'Selling Price',
        taxLabel: 'Unit Cost',
        qtyLabel: 'Current Stock Qty',
        partyLabel: 'Primary Supplier',
      };
    case 'quotation':
      return {
        module: 'quotation',
        label: 'Commercial Quotation',
        codePrefix: 'QT',
        defaultStatus: 'Sent',
        amountLabel: 'Net Subtotal',
        taxLabel: 'GST Amount (18%)',
        qtyLabel: 'Line Units',
        partyLabel: 'Customer Name',
      };
    case 'lead':
      return {
        module: 'lead',
        label: 'CRM Deals & Leads',
        codePrefix: 'LEAD',
        defaultStatus: 'Qualified',
        amountLabel: 'Estimated Deal Value',
        taxLabel: 'Expected GST',
        qtyLabel: 'Deal Units',
        partyLabel: 'Prospect Organization',
      };
    case 'employee':
      return {
        module: 'employee',
        label: 'Employee / Staff Member',
        codePrefix: 'EMP',
        defaultStatus: 'Active',
        amountLabel: 'Monthly Salary / CTC',
        taxLabel: 'TDS / Deductions',
        qtyLabel: 'Leave Days',
        partyLabel: 'Full Legal Name',
      };
    case 'vendor':
      return {
        module: 'vendor',
        label: 'Vendor / Supplier',
        codePrefix: 'VEN',
        defaultStatus: 'Active',
        amountLabel: 'YTD Procurement',
        taxLabel: 'Credit Terms (Days)',
        qtyLabel: 'Catalog Items',
        partyLabel: 'Vendor Contact Person',
      };
    case 'expense':
      return {
        module: 'expense',
        label: 'Operating Expense',
        codePrefix: 'EXP',
        defaultStatus: 'Paid & Settled',
        amountLabel: 'Net Expense',
        taxLabel: 'Input GST',
        qtyLabel: 'Quantity',
        partyLabel: 'Vendor / Payee',
      };
    case 'task':
      return {
        module: 'task',
        label: 'Execution Task',
        codePrefix: 'TSK',
        defaultStatus: 'To Do',
        amountLabel: 'Estimated Hours',
        taxLabel: 'Logged Hours',
        qtyLabel: 'Sprint Points',
        partyLabel: 'Assignee',
      };
    case 'attendance':
      return {
        module: 'attendance',
        label: 'Attendance Record',
        codePrefix: 'ATT',
        defaultStatus: 'Present',
        amountLabel: 'Worked Hours',
        taxLabel: 'Overtime',
        qtyLabel: 'Shift ID',
        partyLabel: 'Employee Name',
      };
    case 'invoice':
    default:
      return {
        module: 'invoice',
        label: 'GST Tax Invoice',
        codePrefix: 'INV',
        defaultStatus: 'Sent',
        amountLabel: 'Taxable Subtotal',
        taxLabel: 'Output GST',
        qtyLabel: 'Billed Units',
        partyLabel: 'Billed Customer',
      };
  }
}
