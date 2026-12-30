/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { calculateGstBreakdown, roundToTwoDecimals, type GstTaxBreakdown } from '../lib/indiaBusiness';

export interface StatutoryTaxRule {
  ruleId: string;
  hsnSacCode?: string;
  category: string;
  ratePct: number;
  effectiveFromIso: string; // YYYY-MM-DD
  effectiveToIso?: string;   // YYYY-MM-DD (optional)
  description: string;
  isReviewRequired?: boolean;
}

export interface TaxResolutionResult {
  hsnSacCode: string;
  category: string;
  ratePct: number;
  effectiveDate: string;
  ruleId: string;
  isReviewRequired: boolean;
  reviewReason?: string;
  appliedGstBreakdown: GstTaxBreakdown;
  complianceNotice: string;
}

/**
 * Standard baseline Indian GST rules with effective date schedules.
 */
export const BASELINE_STATUTORY_TAX_RULES: StatutoryTaxRule[] = [
  // 1. Tech & Software Professional Services (SAC 9983)
  {
    ruleId: 'gst_sac_9983_2017',
    hsnSacCode: '9983',
    category: 'Information Technology & Software Services',
    ratePct: 18,
    effectiveFromIso: '2017-07-01',
    description: 'Statutory GST on software design, development, cloud SaaS, and IT consultancy services.',
  },
  // 2. Commercial Goods / Industrial Spares (HSN 8483)
  {
    ruleId: 'gst_hsn_8483_2017',
    hsnSacCode: '8483',
    category: 'Gears, Transmission Equipment & Mechanical Spares',
    ratePct: 18,
    effectiveFromIso: '2017-07-01',
    description: 'Standard 18% GST on transmission shafts, cranks, and gearboxes.',
  },
  // 3. Essential Unbranded Food & Agri (HSN 1001)
  {
    ruleId: 'gst_hsn_1001_2017',
    hsnSacCode: '1001',
    category: 'Raw Grains & Agricultural Produce (Unbranded)',
    ratePct: 0,
    effectiveFromIso: '2017-07-01',
    description: 'Exempt 0% GST rate on unbranded grains and primary produce.',
  },
  // 4. Standard Apparel & Textiles (HSN 6109)
  {
    ruleId: 'gst_hsn_6109_2022',
    hsnSacCode: '6109',
    category: 'Garments & Apparel (Value <= 1000)',
    ratePct: 5,
    effectiveFromIso: '2022-01-01',
    description: '5% concessional GST on cotton garments up to statutory threshold.',
  },
  // 5. Dining & Restaurant Services (SAC 9963)
  {
    ruleId: 'gst_sac_9963_2017',
    hsnSacCode: '9963',
    category: 'Restaurant & Dining (Non-AC / Standalone without ITC)',
    ratePct: 5,
    effectiveFromIso: '2017-11-15',
    description: '5% GST on standalone restaurants without input tax credit claims.',
  },
];

/**
 * Resolves the applicable tax rate for a product or service based on its HSN/SAC code, category,
 * and the specific transaction/invoice date.
 * Flags uncertain, unclassified, or unverified items for manual compliance review.
 */
export function resolveEffectiveTaxRate(
  hsnSacCode: string | undefined,
  category: string,
  transactionDateIso: string,
  options?: {
    customRules?: StatutoryTaxRule[];
    supplierStateCode?: string;
    customerStateCode?: string;
    taxableAmount?: number;
  }
): TaxResolutionResult {
  const cleanDate = (transactionDateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const cleanHsn = (hsnSacCode || '').trim().replace(/[^0-9]/g, '');
  const cleanCat = (category || '').trim().toLowerCase();

  const rules = [...(options?.customRules || []), ...BASELINE_STATUTORY_TAX_RULES];

  // Filter rules by date validity
  const validRules = rules.filter((r) => {
    if (r.effectiveFromIso && cleanDate < r.effectiveFromIso) return false;
    if (r.effectiveToIso && cleanDate > r.effectiveToIso) return false;
    return true;
  });

  // Priority 1: Match by exact HSN/SAC Code
  let matchedRule: StatutoryTaxRule | undefined;
  if (cleanHsn) {
    matchedRule = validRules.find((r) => r.hsnSacCode === cleanHsn);
  }

  // Priority 2: Match by Category keywords if no exact HSN matched
  if (!matchedRule && cleanCat) {
    matchedRule = validRules.find((r) => cleanCat.includes(r.category.toLowerCase()) || r.category.toLowerCase().includes(cleanCat));
  }

  let ratePct = 18; // Default fallback
  let isReviewRequired = false;
  let reviewReason: string | undefined;
  let ruleId = 'default_fallback_18';

  if (matchedRule) {
    ratePct = matchedRule.ratePct;
    ruleId = matchedRule.ruleId;
    isReviewRequired = Boolean(matchedRule.isReviewRequired);
  } else {
    // Unclassified item
    isReviewRequired = true;
    reviewReason = `No statutory GST classification verified for HSN/SAC "${hsnSacCode || 'None'}" and Category "${category || 'General'}". Defaulting to standard 18% pending CA / tax professional review.`;
  }

  const baseAmount = Number(options?.taxableAmount) || 0;
  const supplierState = options?.supplierStateCode || '27';
  const customerState = options?.customerStateCode || '27';

  const appliedGstBreakdown = calculateGstBreakdown(baseAmount, ratePct, supplierState, customerState);

  return {
    hsnSacCode: cleanHsn || 'Unspecified',
    category: category || 'General Merchandise',
    ratePct,
    effectiveDate: cleanDate,
    ruleId,
    isReviewRequired,
    reviewReason,
    appliedGstBreakdown,
    complianceNotice:
      'Disclaimer: Statutory tax rates are algorithmic guidelines and must be independently verified by a certified Chartered Accountant or tax professional prior to filing official tax returns.',
  };
}

/**
 * Creates an immutable tax calculation snapshot payload for storing on an invoice record.
 * Guarantees that future tax rate changes will NEVER retroactively alter historical invoices.
 */
export function buildImmutableInvoiceTaxSnapshot(
  taxableAmount: number,
  resolution: TaxResolutionResult
): {
  taxRatePct: number;
  hsnSacCode: string;
  appliedRuleId: string;
  appliedDateIso: string;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTaxAmount: number;
  grandTotal: number;
  isInterState: boolean;
  complianceNotice: string;
} {
  const breakdown = resolution.appliedGstBreakdown;
  return {
    taxRatePct: resolution.ratePct,
    hsnSacCode: resolution.hsnSacCode,
    appliedRuleId: resolution.ruleId,
    appliedDateIso: resolution.effectiveDate,
    cgstAmount: breakdown.cgstAmount,
    sgstAmount: breakdown.sgstAmount,
    igstAmount: breakdown.igstAmount,
    totalTaxAmount: breakdown.totalTax,
    grandTotal: breakdown.grandTotal,
    isInterState: breakdown.isInterState,
    complianceNotice: resolution.complianceNotice,
  };
}
