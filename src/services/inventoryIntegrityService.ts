import { WorkspaceRecord, TenantSecurityContext } from '../types/domain';
import { roundToTwoDecimals } from '../lib/indiaBusiness';

export interface InventoryDiscrepancy {
  productId: string;
  productCode: string;
  productTitle: string;
  theoreticalStock: number;
  actualStock: number;
  discrepancyQty: number;
  discrepancyValuation: number;
  severity: 'low' | 'medium' | 'high';
}

export interface InventoryAuditReport {
  timestamp: string;
  totalProductsAudited: number;
  totalDiscrepanciesFound: number;
  totalDiscrepancyValue: number;
  discrepancies: InventoryDiscrepancy[];
}

/**
 * Analyzes inventory records and stock movements to detect unexplained discrepancies.
 * Formula: Theoretical = Sum(Stock In) - Sum(Stock Out)
 */
export function analyzeInventoryIntegrity(
  records: WorkspaceRecord[],
  targetWorkspaceId?: string
): InventoryAuditReport {
  const isolated = targetWorkspaceId
    ? records.filter((r) => r && r.workspaceId === targetWorkspaceId)
    : records;

  const products = isolated.filter((r) => r.module === 'product');
  const movements = isolated.filter((r) => r.module === 'stock_movement');

  const discrepancies: InventoryDiscrepancy[] = [];
  let totalDiscrepancyValue = 0;

  for (const product of products) {
    const cleanCode = product.code.toLowerCase().trim();

    // Exact SKU matching across movements to prevent substring pollution (e.g. SKU-1 vs SKU-10)
    const productMovements = movements.filter((m) => {
      const refCode = (m.referenceCode || '').toLowerCase().trim();
      if (refCode === cleanCode) return true;

      const title = (m.title || '').toLowerCase();
      if (title.includes(`sku ${cleanCode}`) || title.includes(`sku: ${cleanCode}`)) return true;

      const notes = (m.notes || '').toLowerCase();
      // Use regex word boundary check for notes
      const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:sku|product|item|code)\\s*[:#-]?\\s*\\b${escaped}\\b`, 'i');
      return regex.test(notes);
    });

    // Chronologically sort movements by dateIso / createdAt before computing running balance
    productMovements.sort((a, b) => {
      const dateA = String(a.dateIso || a.createdAt || '');
      const dateB = String(b.dateIso || b.createdAt || '');
      return dateA.localeCompare(dateB);
    });

    // Check if movements include explicit initial Stock In (+) or Cycle Count (=)
    const hasInitialBaseline = productMovements.some(
      (m) =>
        m.status.includes('Cycle Count (=)') ||
        m.code.includes('MOV-INIT') ||
        m.subtitle?.toLowerCase().includes('initial') ||
        m.notes?.toLowerCase().includes('initial')
    );

    let theoretical = 0;
    if (!hasInitialBaseline && productMovements.length > 0) {
      let netMov = 0;
      for (const m of productMovements) {
        const q = Number(m.quantity) || 0;
        if (m.status.includes('In (+)')) netMov += q;
        else if (m.status.includes('Out (-)')) netMov -= q;
      }
      theoretical = (Number(product.quantity) || 0) - netMov;
    }

    for (const mov of productMovements) {
      const qty = Number(mov.quantity) || 0;
      if (mov.status.includes('In (+)')) {
        theoretical += qty;
      } else if (mov.status.includes('Out (-)')) {
        theoretical -= qty;
      } else if (mov.status.includes('Cycle Count (=)')) {
        theoretical = typeof mov.balance === 'number' ? mov.balance : qty;
      }
    }

    theoretical = roundToTwoDecimals(theoretical);
    const actual = roundToTwoDecimals(product.quantity);
    const diff = roundToTwoDecimals(actual - theoretical);

    if (Math.abs(diff) > 0.0001) {
      const unitCost = product.taxAmount || 0;
      const valuation = roundToTwoDecimals(diff * unitCost);

      discrepancies.push({
        productId: product.recordId,
        productCode: product.code,
        productTitle: product.title,
        theoreticalStock: theoretical,
        actualStock: actual,
        discrepancyQty: diff,
        discrepancyValuation: valuation,
        severity: Math.abs(diff) > (product.minThreshold || 10) ? 'high' : 'medium',
      });

      totalDiscrepancyValue += valuation;
    }
  }

  return {
    timestamp: new Date().toISOString(),
    totalProductsAudited: products.length,
    totalDiscrepanciesFound: discrepancies.length,
    totalDiscrepancyValue: roundToTwoDecimals(totalDiscrepancyValue),
    discrepancies,
  };
}
