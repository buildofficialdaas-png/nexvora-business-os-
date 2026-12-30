/**
 * NEXVORA India-Ready Business Experience Utilities
 * Comprehensive Indian Rupee (INR) formatting, Indian date/time parsing,
 * GSTIN state-code extraction & validation, and GST (CGST/SGST/IGST) calculations.
 */

export const DEFAULT_INDIAN_TIMEZONE = 'Asia/Kolkata';

export const INDIAN_GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

export const UNION_TERRITORY_UTGST_CODES = new Set(['04', '26', '31', '35', '38']);

export const COMMON_GST_RATES = [0, 5, 12, 18, 28] as const;
export type CommonGstRate = (typeof COMMON_GST_RATES)[number];
export type GstSupplyType = 'intra_state' | 'intra_ut' | 'inter_state';

/**
 * Validates 15-character GSTIN according to Indian statutory rules:
 * - Characters 1-2: State Code (01-38 or 97)
 * - Characters 3-12: 10-character PAN of entity (5 letters + 4 digits + 1 letter)
 * - Character 13: Entity number of same PAN in the state (1-9, A-Z)
 * - Character 14: Default character 'Z'
 * - Character 15: Check digit (alphanumeric)
 */
export function validateGstin(gstin: string): {
  isValid: boolean;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  error?: string;
} {
  const clean = (gstin || '').trim().toUpperCase();
  if (!clean) {
    return { isValid: false, error: 'GSTIN cannot be empty.' };
  }
  if (clean.length !== 15) {
    return { isValid: false, error: `GSTIN must be exactly 15 characters (received ${clean.length}).` };
  }

  const regex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  if (!regex.test(clean)) {
    return {
      isValid: false,
      error: 'Invalid GSTIN syntax. Expected format: 2-digit state code + 10-char PAN + entity code + Z + check digit.',
    };
  }

  const stateCode = clean.slice(0, 2);
  const stateName = INDIAN_GST_STATES[stateCode];
  if (!stateName) {
    return { isValid: false, error: `Unknown Indian State code "${stateCode}" in GSTIN.` };
  }

  const pan = clean.slice(2, 12);
  return {
    isValid: true,
    stateCode,
    stateName,
    pan,
  };
}

/**
 * Rounds a financial number to two decimal places using standard half-up arithmetic.
 */
export function roundToTwoDecimals(num: number): number {
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export interface GstTaxBreakdown {
  taxableAmount: number;
  ratePct: number;
  isInterState: boolean;
  supplyType: GstSupplyType;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  utgstRate: number;
  utgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
  grandTotal: number;
  supplierState: string;
  placeOfSupplyState: string;
}

/**
 * Calculates Indian GST tax distribution:
 * - Intra-State (Supplier State == Place of Supply): CGST (half rate) + SGST (half rate)
 * - Union Territory (Chandigarh 04, DNH&DD 26, Lakshadweep 31, A&N 35, Ladakh 38): CGST (half) + UTGST (half)
 * - Inter-State (Supplier State != Place of Supply): IGST (full rate)
 * Enforces half-up two-decimal financial precision.
 */
export function calculateGstBreakdown(
  taxableAmount: number,
  ratePct: number,
  supplierStateCode: string = '27',
  customerStateCode: string = supplierStateCode,
  explicitSupplyType?: GstSupplyType
): GstTaxBreakdown {
  const base = Math.max(0, Number.isFinite(taxableAmount) ? taxableAmount : 0);
  const rate = Math.max(0, Number.isFinite(ratePct) ? ratePct : 0);

  const cleanSupplier = (supplierStateCode || '27').trim().slice(0, 2);
  const cleanCustomer = (customerStateCode || cleanSupplier).trim().slice(0, 2);
  const inferredSupplyType: GstSupplyType =
    explicitSupplyType ||
    (cleanSupplier !== cleanCustomer
      ? 'inter_state'
      : UNION_TERRITORY_UTGST_CODES.has(cleanSupplier)
      ? 'intra_ut'
      : 'intra_state');
  const isInterState = inferredSupplyType === 'inter_state';

  const totalTaxCalculated = roundToTwoDecimals((base * rate) / 100);

  let cgstRate = 0;
  let cgstAmount = 0;
  let sgstRate = 0;
  let sgstAmount = 0;
  let utgstRate = 0;
  let utgstAmount = 0;
  let igstRate = 0;
  let igstAmount = 0;

  if (inferredSupplyType === 'inter_state') {
    igstRate = rate;
    igstAmount = totalTaxCalculated;
  } else if (inferredSupplyType === 'intra_ut') {
    cgstRate = rate / 2;
    utgstRate = rate / 2;
    cgstAmount = roundToTwoDecimals(totalTaxCalculated / 2);
    utgstAmount = roundToTwoDecimals(totalTaxCalculated - cgstAmount);
  } else {
    cgstRate = rate / 2;
    sgstRate = rate / 2;
    // Split tax evenly, assigning any fractional penny discrepancy to CGST
    cgstAmount = roundToTwoDecimals(totalTaxCalculated / 2);
    sgstAmount = roundToTwoDecimals(totalTaxCalculated - cgstAmount);
  }

  const grandTotal = roundToTwoDecimals(base + totalTaxCalculated);

  return {
    taxableAmount: roundToTwoDecimals(base),
    ratePct: rate,
    isInterState,
    supplyType: inferredSupplyType,
    cgstRate,
    cgstAmount,
    sgstRate,
    sgstAmount,
    utgstRate,
    utgstAmount,
    igstRate,
    igstAmount,
    totalTax: totalTaxCalculated,
    grandTotal,
    supplierState: INDIAN_GST_STATES[cleanSupplier] || `State ${cleanSupplier}`,
    placeOfSupplyState: INDIAN_GST_STATES[cleanCustomer] || `State ${cleanCustomer}`,
  };
}

/**
 * Formats a currency amount into standard Indian Rupee notation (₹):
 * Uses `en-IN` numbering format: Lakhs (1,00,000) and Crores (1,00,00,000).
 */
export function formatInr(
  amount: number,
  options?: { showPaise?: boolean; showSymbol?: boolean }
): string {
  const val = Number.isFinite(amount) ? amount : 0;
  const showPaise = options?.showPaise ?? true;
  const showSymbol = options?.showSymbol ?? true;

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showPaise ? 2 : 0,
    maximumFractionDigits: showPaise ? 2 : 0,
  }).format(val);

  return showSymbol ? `₹${formatted}` : formatted;
}

/**
 * Formats general numeric metrics in the Indian numbering system.
 */
export function formatIndianNumber(val: number, decimals: number = 0): string {
  if (!Number.isFinite(val)) return '0';
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

/**
 * Formats an ISO date string or timestamp into standard Indian date format (DD/MM/YYYY).
 */
export function formatIndianDate(
  dateInput: string | number | Date | undefined,
  timeZone: string = DEFAULT_INDIAN_TIMEZONE
): string {
  if (!dateInput) return '—';
  try {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return String(dateInput);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: timeZone || DEFAULT_INDIAN_TIMEZONE,
    }).format(d);
  } catch {
    return String(dateInput);
  }
}

/**
 * Formats date and time into standard Indian format (DD/MM/YYYY, hh:mm A).
 */
export function formatIndianDateTime(
  dateInput: string | number | Date | undefined,
  timeZone: string = DEFAULT_INDIAN_TIMEZONE
): string {
  if (!dateInput) return '—';
  try {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return String(dateInput);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: timeZone || DEFAULT_INDIAN_TIMEZONE,
    }).format(d);
  } catch {
    return String(dateInput);
  }
}

/**
 * Validates and formats Indian statutory invoice number.
 * Under CGST Rule 46(b), invoice numbers must be consecutive, unique per financial year,
 * not exceed 16 characters, and contain only alphabets, numerals, and special characters '-' or '/'.
 */
export function validateIndianInvoiceNumber(code: string): { isValid: boolean; error?: string } {
  const clean = (code || '').trim();
  if (!clean) return { isValid: false, error: 'Invoice number is required.' };
  if (clean.length > 16) {
    return {
      isValid: false,
      error: `Invoice number "${clean}" exceeds Rule 46 maximum length of 16 characters (length: ${clean.length}).`,
    };
  }
  const regex = /^[a-zA-Z0-9\-\/]+$/;
  if (!regex.test(clean)) {
    return {
      isValid: false,
      error: 'Invoice number can only contain alphanumeric characters, hyphens (-), and slashes (/).',
    };
  }
  return { isValid: true };
}

/**
 * Generates a localized, professional WhatsApp payment collection reminder link & message
 * for Indian customers with overdue GST invoices.
 */
export function generateWhatsAppPaymentReminder(params: {
  customerName: string;
  customerPhone: string;
  invoiceCode: string;
  amountDue: number;
  dueDateIso: string;
  businessName: string;
  upiId?: string;
}): { text: string; whatsappUrl: string } {
  const phoneClean = (params.customerPhone || '').replace(/[^0-9]/g, '');
  const phoneFormatted = phoneClean.length === 10 ? `91${phoneClean}` : phoneClean;

  const text = `Namaste ${params.customerName || 'Valued Customer'},\n\nThis is a gentle payment reminder from *${params.businessName || 'our business'}* regarding Tax Invoice *${params.invoiceCode}* for an outstanding balance of *${formatInr(params.amountDue)}* (Due Date: ${formatIndianDate(params.dueDateIso)}).\n\n${params.upiId ? `You can pay instantly via UPI to *${params.upiId}* or scan our QR code.\n\n` : ''}Please share the payment reference once transferred. Thank you for your continued business!\n\nRegards,\n*${params.businessName || 'Management'}*`;

  const encodedText = encodeURIComponent(text);
  const whatsappUrl = phoneFormatted ? `https://wa.me/${phoneFormatted}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;

  return { text, whatsappUrl };
}

export interface TaxBucketTotals {
  cgst: number;
  sgst: number;
  igst: number;
  utgst: number;
  totalTax: number;
  taxableValue: number;
  recordCount: number;
}

export interface GstLedgerLineItem {
  recordId: string;
  code: string;
  title: string;
  module: string;
  dateIso: string;
  partyName: string;
  partyGstin: string;
  status: string;
  supplyType: GstSupplyType;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  utgstAmount: number;
  totalTax: number;
  isB2b: boolean;
}

export interface WorkspaceGstSummary {
  supplierStateCode: string;
  supplierStateName: string;
  inputTax: TaxBucketTotals;
  outputTax: TaxBucketTotals;
  openingItc: {
    cgst: number;
    sgst: number;
    igst: number;
    utgst: number;
    total: number;
  };
  netByHead: {
    cgst: number;
    sgst: number;
    igst: number;
    utgst: number;
  };
  netDifference: number; // Output - (Input + Opening ITC)
  netTaxPayable: number;
  netTaxRefundable: number;
  position: 'PAYABLE' | 'REFUNDABLE' | 'BALANCED';
  b2bTaxable: number;
  b2bTax: number;
  b2bCount: number;
  b2cTaxable: number;
  b2cTax: number;
  b2cCount: number;
  inputLedger: GstLedgerLineItem[];
  outputLedger: GstLedgerLineItem[];
}

export interface GstRecordLike {
  recordId: string;
  module: string;
  code: string;
  title: string;
  status: string;
  amount: number;
  taxAmount: number;
  partyName: string;
  referenceCode?: string;
  dateIso?: string;
  notes?: string;
}

export function detectSupplyTypeFromRecord(
  rec: GstRecordLike,
  workspaceStateCode: string
): { supplyType: GstSupplyType; counterStateCode: string; isB2b: boolean } {
  const notesUpper = (rec.notes || '').toUpperCase();
  const refUpper = (rec.referenceCode || '').trim().toUpperCase();
  const gstinCheck = refUpper.length === 15 ? validateGstin(refUpper) : { isValid: false };
  const isB2b = Boolean(gstinCheck.isValid);
  const counterStateCode = (gstinCheck.isValid && gstinCheck.stateCode) ? gstinCheck.stateCode : workspaceStateCode;

  if (notesUpper.includes('[GST:IGST]') || notesUpper.includes('IGST')) {
    return { supplyType: 'inter_state', counterStateCode, isB2b };
  }
  if (notesUpper.includes('[GST:CGST_UTGST]') || notesUpper.includes('UTGST')) {
    return { supplyType: 'intra_ut', counterStateCode, isB2b };
  }
  if (notesUpper.includes('[GST:CGST_SGST]')) {
    return { supplyType: 'intra_state', counterStateCode, isB2b };
  }
  if (isB2b && counterStateCode !== workspaceStateCode) {
    return { supplyType: 'inter_state', counterStateCode, isB2b };
  }
  if (UNION_TERRITORY_UTGST_CODES.has(workspaceStateCode)) {
    return { supplyType: 'intra_ut', counterStateCode, isB2b };
  }
  return { supplyType: 'intra_state', counterStateCode, isB2b };
}

function splitExactTaxAmount(
  totalTax: number,
  supplyType: GstSupplyType
): { cgst: number; sgst: number; igst: number; utgst: number } {
  const cleanTax = roundToTwoDecimals(Math.max(0, Number.isFinite(totalTax) ? totalTax : 0));
  if (cleanTax === 0) {
    return { cgst: 0, sgst: 0, igst: 0, utgst: 0 };
  }
  if (supplyType === 'inter_state') {
    return { cgst: 0, sgst: 0, igst: cleanTax, utgst: 0 };
  }
  const half = roundToTwoDecimals(cleanTax / 2);
  const remainder = roundToTwoDecimals(cleanTax - half);
  if (supplyType === 'intra_ut') {
    return { cgst: half, sgst: 0, igst: 0, utgst: remainder };
  }
  return { cgst: half, sgst: remainder, igst: 0, utgst: 0 };
}

/**
 * Automatically computes real-time Input Tax (Purchases), Output Tax (Sales),
 * and Net Tax Payable / Refundable across all valid ERP records for Indian GST compliance.
 */
export function computeWorkspaceGstSummary(
  records: GstRecordLike[],
  workspaceTaxIdOrState: string = '27',
  options?: {
    startDateIso?: string;
    endDateIso?: string;
    openingItc?: { cgst?: number; sgst?: number; igst?: number; utgst?: number };
  }
): WorkspaceGstSummary {
  const gstinMeta = validateGstin(workspaceTaxIdOrState);
  const supplierStateCode = gstinMeta.isValid && gstinMeta.stateCode
    ? gstinMeta.stateCode
    : /^[0-9]{2}$/.test((workspaceTaxIdOrState || '').trim().slice(0, 2))
    ? (workspaceTaxIdOrState || '').trim().slice(0, 2)
    : '27';
  const supplierStateName = INDIAN_GST_STATES[supplierStateCode] || `State ${supplierStateCode}`;

  const startIso = options?.startDateIso?.trim() || '';
  const endIso = options?.endDateIso?.trim() || '';

  const inRange = (dateIso?: string) => {
    if (!startIso && !endIso) return true;
    const d = (dateIso || '').slice(0, 10);
    if (!d) return true;
    if (startIso && d < startIso) return false;
    if (endIso && d > endIso) return false;
    return true;
  };

  const outputTax: TaxBucketTotals = {
    cgst: 0,
    sgst: 0,
    igst: 0,
    utgst: 0,
    totalTax: 0,
    taxableValue: 0,
    recordCount: 0,
  };

  const inputTax: TaxBucketTotals = {
    cgst: 0,
    sgst: 0,
    igst: 0,
    utgst: 0,
    totalTax: 0,
    taxableValue: 0,
    recordCount: 0,
  };

  const outputLedger: GstLedgerLineItem[] = [];
  const inputLedger: GstLedgerLineItem[] = [];

  let b2bTaxable = 0;
  let b2bTax = 0;
  let b2bCount = 0;
  let b2cTaxable = 0;
  let b2cTax = 0;
  let b2cCount = 0;

  // Track POs already billed by Vendor Bills to prevent double-counting Input Tax
  const vendorBillRefs = new Set(
    records
      .filter((r) => r.module === 'vendor_bill' && r.status !== 'Cancelled' && r.status !== 'Void')
      .map((r) => (r.referenceCode || '').trim().toUpperCase())
      .filter(Boolean)
  );

  for (const r of records) {
    if (r.status === 'Cancelled' || r.status === 'Void') continue;
    if (!inRange(r.dateIso)) continue;

    const isSalesTaxModule =
      r.module === 'invoice' || r.module === 'pos_receipt' || r.module === 'online_order';
    const isPurchaseTaxModule =
      r.module === 'vendor_bill' ||
      r.module === 'expense' ||
      (r.module === 'purchase_order' && !vendorBillRefs.has((r.code || '').trim().toUpperCase()));

    if (!isSalesTaxModule && !isPurchaseTaxModule) continue;

    const taxable = roundToTwoDecimals(Math.max(0, r.amount || 0));
    const taxAmt = roundToTwoDecimals(Math.max(0, r.taxAmount || 0));
    const { supplyType, isB2b } = detectSupplyTypeFromRecord(r, supplierStateCode);
    const split = splitExactTaxAmount(taxAmt, supplyType);

    const item: GstLedgerLineItem = {
      recordId: r.recordId,
      code: r.code,
      title: r.title,
      module: r.module,
      dateIso: r.dateIso || '',
      partyName: r.partyName || 'Unassigned Party',
      partyGstin: isB2b ? (r.referenceCode || '').trim().toUpperCase() : '',
      status: r.status,
      supplyType,
      taxableAmount: taxable,
      cgstAmount: split.cgst,
      sgstAmount: split.sgst,
      igstAmount: split.igst,
      utgstAmount: split.utgst,
      totalTax: taxAmt,
      isB2b,
    };

    if (isSalesTaxModule) {
      outputTax.taxableValue = roundToTwoDecimals(outputTax.taxableValue + taxable);
      outputTax.cgst = roundToTwoDecimals(outputTax.cgst + split.cgst);
      outputTax.sgst = roundToTwoDecimals(outputTax.sgst + split.sgst);
      outputTax.igst = roundToTwoDecimals(outputTax.igst + split.igst);
      outputTax.utgst = roundToTwoDecimals(outputTax.utgst + split.utgst);
      outputTax.totalTax = roundToTwoDecimals(outputTax.totalTax + taxAmt);
      outputTax.recordCount += 1;
      outputLedger.push(item);

      if (isB2b) {
        b2bTaxable = roundToTwoDecimals(b2bTaxable + taxable);
        b2bTax = roundToTwoDecimals(b2bTax + taxAmt);
        b2bCount += 1;
      } else {
        b2cTaxable = roundToTwoDecimals(b2cTaxable + taxable);
        b2cTax = roundToTwoDecimals(b2cTax + taxAmt);
        b2cCount += 1;
      }
    } else if (isPurchaseTaxModule) {
      inputTax.taxableValue = roundToTwoDecimals(inputTax.taxableValue + taxable);
      inputTax.cgst = roundToTwoDecimals(inputTax.cgst + split.cgst);
      inputTax.sgst = roundToTwoDecimals(inputTax.sgst + split.sgst);
      inputTax.igst = roundToTwoDecimals(inputTax.igst + split.igst);
      inputTax.utgst = roundToTwoDecimals(inputTax.utgst + split.utgst);
      inputTax.totalTax = roundToTwoDecimals(inputTax.totalTax + taxAmt);
      inputTax.recordCount += 1;
      inputLedger.push(item);
    }
  }

  const openingCgst = roundToTwoDecimals(Math.max(0, options?.openingItc?.cgst || 0));
  const openingSgst = roundToTwoDecimals(Math.max(0, options?.openingItc?.sgst || 0));
  const openingIgst = roundToTwoDecimals(Math.max(0, options?.openingItc?.igst || 0));
  const openingUtgst = roundToTwoDecimals(Math.max(0, options?.openingItc?.utgst || 0));
  const openingTotal = roundToTwoDecimals(openingCgst + openingSgst + openingIgst + openingUtgst);

  const effectiveInputCgst = roundToTwoDecimals(inputTax.cgst + openingCgst);
  const effectiveInputSgst = roundToTwoDecimals(inputTax.sgst + openingSgst);
  const effectiveInputIgst = roundToTwoDecimals(inputTax.igst + openingIgst);
  const effectiveInputUtgst = roundToTwoDecimals(inputTax.utgst + openingUtgst);
  const effectiveTotalInput = roundToTwoDecimals(inputTax.totalTax + openingTotal);

  const netByHead = {
    cgst: roundToTwoDecimals(outputTax.cgst - effectiveInputCgst),
    sgst: roundToTwoDecimals(outputTax.sgst - effectiveInputSgst),
    igst: roundToTwoDecimals(outputTax.igst - effectiveInputIgst),
    utgst: roundToTwoDecimals(outputTax.utgst - effectiveInputUtgst),
  };

  const netDifference = roundToTwoDecimals(outputTax.totalTax - effectiveTotalInput);
  const netTaxPayable = netDifference > 0 ? netDifference : 0;
  const netTaxRefundable = netDifference < 0 ? Math.abs(netDifference) : 0;
  const position: WorkspaceGstSummary['position'] =
    netDifference > 0 ? 'PAYABLE' : netDifference < 0 ? 'REFUNDABLE' : 'BALANCED';

  return {
    supplierStateCode,
    supplierStateName,
    inputTax,
    outputTax,
    openingItc: {
      cgst: openingCgst,
      sgst: openingSgst,
      igst: openingIgst,
      utgst: openingUtgst,
      total: openingTotal,
    },
    netByHead,
    netDifference,
    netTaxPayable,
    netTaxRefundable,
    position,
    b2bTaxable,
    b2bTax,
    b2bCount,
    b2cTaxable,
    b2cTax,
    b2cCount,
    inputLedger,
    outputLedger,
  };
}
