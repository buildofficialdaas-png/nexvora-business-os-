/**
 * Business Forecasting Service Tests
 * Verifies deterministic projection logic, scenario analysis, explainability,
 * limitations, liquidity risk detection, unusual expense patterns, and workspace isolation.
 */

import {
  calculateTenantForecasts,
  detectUnusualSpending,
} from '../src/services/businessForecastingService';
import { WorkspaceRecord } from '../src/types/domain';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runTests() {
  console.log('--- Starting Business Forecasting Service Tests ---');

  const workspaceId = 'ws-forecast-test';
  const ownerId = 'owner-789';
  const now = new Date('2026-11-01T12:00:00'); // Testing for Nov forecast
  const nowMs = now.getTime();

  // Baseline 3-month history:
  // Aug 2026: Rev 10,000, Exp 4,000 (Category: Operations)
  // Sep 2026: Rev 20,000, Exp 6,000 (Category: Operations)
  // Oct 2026: Rev 30,000, Exp 8,000 (Category: Operations)
  const mockRecords: WorkspaceRecord[] = [
    // Aug 2026
    { recordId: 'r1', workspaceId, ownerId, module: 'invoice', code: 'INV-A', title: '', subtitle: '', status: 'Paid', category: 'General', priority: '', amount: 10000, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-08-15', notes: '' },
    { recordId: 'e1', workspaceId, ownerId, module: 'expense', code: 'EXP-A', title: '', subtitle: '', status: 'Paid', category: 'Operations', priority: '', amount: 4000, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-08-10', notes: '' },
    
    // Sept 2026
    { recordId: 'r2', workspaceId, ownerId, module: 'invoice', code: 'INV-S', title: '', subtitle: '', status: 'Paid', category: 'General', priority: '', amount: 20000, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-09-15', notes: '' },
    { recordId: 'e2', workspaceId, ownerId, module: 'expense', code: 'EXP-S', title: '', subtitle: '', status: 'Paid', category: 'Operations', priority: '', amount: 6000, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-09-10', notes: '' },
    
    // Oct 2026
    { recordId: 'r3', workspaceId, ownerId, module: 'invoice', code: 'INV-O', title: '', subtitle: '', status: 'Paid', category: 'General', priority: '', amount: 30000, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-10-15', notes: '' },
    { recordId: 'e3', workspaceId, ownerId, module: 'expense', code: 'EXP-O', title: '', subtitle: '', status: 'Paid', category: 'Operations', priority: '', amount: 8000, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-10-10', notes: '' },

    // Inventory Catalog SKU
    { recordId: 'p1', workspaceId, ownerId, module: 'product', code: 'PROD-1', title: 'Product 1', subtitle: '', status: 'Active', category: '', priority: '', amount: 0, taxAmount: 0, quantity: 10, minThreshold: 5, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-11-01', notes: '' },
    // 5 sales in Oct (sufficient history: >= 3)
    { recordId: 's1', workspaceId, ownerId, module: 'online_order', code: 'S1', title: '', subtitle: '', status: 'Paid', category: '', priority: '', amount: 0, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: 'PROD-1', dateIso: '2026-10-05', notes: '' },
    { recordId: 's2', workspaceId, ownerId, module: 'online_order', code: 'S2', title: '', subtitle: '', status: 'Paid', category: '', priority: '', amount: 0, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: 'PROD-1', dateIso: '2026-10-10', notes: '' },
    { recordId: 's3', workspaceId, ownerId, module: 'online_order', code: 'S3', title: '', subtitle: '', status: 'Paid', category: '', priority: '', amount: 0, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: 'PROD-1', dateIso: '2026-10-15', notes: '' },
    { recordId: 's4', workspaceId, ownerId, module: 'online_order', code: 'S4', title: '', subtitle: '', status: 'Paid', category: '', priority: '', amount: 0, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: 'PROD-1', dateIso: '2026-10-20', notes: '' },
    { recordId: 's5', workspaceId, ownerId, module: 'online_order', code: 'S5', title: '', subtitle: '', status: 'Paid', category: '', priority: '', amount: 0, taxAmount: 0, quantity: 1, minThreshold: 0, balance: 0, partyName: '', partyEmail: '', referenceCode: 'PROD-1', dateIso: '2026-10-25', notes: '' },
  ];

  // ==========================================
  // Test 1: Deterministic Multi-Scenario Math
  // ==========================================
  const result = calculateTenantForecasts(mockRecords, workspaceId, { referenceTimeMs: nowMs, historicalMonths: 3 });
  
  // Avg Rev = (10k + 20k + 30k) / 3 = 20,000
  // Avg Exp = (4k + 6k + 8k) / 3 = 6,000
  const expected = result.scenarios.find(s => s.scenario === 'expected');
  assert(expected !== undefined, 'Expected scenario must exist');
  assert(expected?.forecastedRevenue === 20000, 'Expected revenue should be deterministic average: 20000');
  assert(expected?.forecastedExpenses === 6000, 'Expected expenses should be deterministic average: 6000');
  assert(expected?.forecastedCashFlow === 14000, 'Expected cash flow should be 20000 - 6000 = 14000');
  assert(expected?.dataQuality === 'high', 'Data quality should be high with 3 months of data');

  const downside = result.scenarios.find(s => s.scenario === 'downside');
  assert(downside?.forecastedRevenue === Math.round(20000 * 0.85), 'Downside revenue should be -15%');
  assert(downside?.forecastedExpenses === Math.round(6000 * 1.05), 'Downside expenses should be +5%');
  assert(downside?.forecastedCashFlow === (17000 - 6300), 'Downside cash flow should be 10700');

  const upside = result.scenarios.find(s => s.scenario === 'upside');
  assert(upside?.forecastedRevenue === Math.round(20000 * 1.15), 'Upside revenue should be +15%');
  assert(upside?.forecastedExpenses === Math.round(6000 * 0.95), 'Upside expenses should be -5%');

  // ==========================================
  // Test 2: Explainability & Limitations
  // ==========================================
  assert(Array.isArray(expected?.limitations), 'Forecast must include limitations array');
  assert(expected!.limitations.length >= 2, 'Forecast limitations must contain at least 2 explicit constraints');
  assert(expected!.calculationBasis.includes('3-month historical average'), 'Calculation basis must detail exact historical window');

  // ==========================================
  // Test 3: Inventory Depletion & Velocity
  // ==========================================
  // 5 units in 30 days = 0.166 units/day. Current stock = 10 units -> ~60 days remaining (no immediate alert > 14 days)
  assert(result.inventoryForecasts.length === 0, 'No inventory alert if stock is sufficient (>14 days)');

  // Drop stock to 1 unit -> 1 / 0.166 = 6 days remaining -> within 14 days window
  const lowStockRecords = [...mockRecords];
  lowStockRecords.find(r => r.recordId === 'p1')!.quantity = 1;
  const resultLowStock = calculateTenantForecasts(lowStockRecords, workspaceId, { referenceTimeMs: nowMs });
  assert(resultLowStock.inventoryForecasts.length === 1, 'Should alert if stock is low relative to sales velocity');
  assert(resultLowStock.inventoryForecasts[0].estimatedDaysRemaining === 6, 'Estimated days remaining should be 6');
  assert(resultLowStock.inventoryForecasts[0].productCode === 'PROD-1', 'Alert must identify product code');

  // Insufficient inventory history (< 3 sales records) -> Do NOT invent demand
  const insufficientSalesRecords = mockRecords.filter(r => r.recordId !== 's4' && r.recordId !== 's5' && r.recordId !== 's3');
  // only 2 sales left
  const resultInsufficientSales = calculateTenantForecasts(insufficientSalesRecords, workspaceId, { referenceTimeMs: nowMs });
  assert(resultInsufficientSales.inventoryForecasts.length === 0, 'Must NOT invent demand or forecast stockout when sales records < 3');

  // ==========================================
  // Test 4: Cash Flow Liquidity Shortfall
  // ==========================================
  // Outflow 6k < Inflow 20k -> No risk
  assert(result.cashFlowRisks.length === 0, 'No cash flow risk if inflow > outflow');

  // Force expenses to 30,000/mo while revenue is 20,000/mo -> Shortfall of 10,000
  const fatalExpenses = mockRecords.filter(r => r.module === 'expense').map(r => ({ ...r, amount: 30000 }));
  const resultFatal = calculateTenantForecasts([...mockRecords.filter(r => r.module !== 'expense'), ...fatalExpenses], workspaceId, { referenceTimeMs: nowMs });
  assert(resultFatal.cashFlowRisks.length === 1, 'Should detect cash flow risk if outflow > inflow');
  assert(resultFatal.cashFlowRisks[0].estimatedShortfall === 10000, 'Estimated shortfall should equal outflow - inflow');
  assert(resultFatal.cashFlowRisks[0].severity === 'high', 'Severity should be high for 10k shortfall');

  // ==========================================
  // Test 5: Unusual Expense Pattern Detection
  // ==========================================
  // Baseline Operations avg = 6000 across Aug, Sep, Oct.
  // Add a spike in Nov (current month) of 12,000 for Operations (+100% spike)
  const spikedRecords = [...mockRecords];
  spikedRecords.push({
    recordId: 'e-spike',
    workspaceId,
    ownerId,
    module: 'expense',
    code: 'EXP-SPIKE',
    title: 'Emergency Server Overhaul',
    subtitle: '',
    status: 'Paid',
    category: 'Operations',
    priority: '',
    amount: 12000,
    taxAmount: 0,
    quantity: 1,
    minThreshold: 0,
    balance: 0,
    partyName: '',
    partyEmail: '',
    referenceCode: '',
    dateIso: '2026-11-01',
    notes: '',
  });

  const patterns = detectUnusualSpending(spikedRecords, now, 3);
  assert(patterns.length >= 1, 'Should detect unusual category spending spike');
  assert(patterns[0].category === 'Operations', 'Spiked category should be Operations');
  assert(patterns[0].deviationPct === 100, 'Deviation percentage should be +100%');

  // ==========================================
  // Test 6: Missing Data Flags & Insufficient Quality
  // ==========================================
  // Empty workspace
  const emptyResult = calculateTenantForecasts([], 'ws-empty', { referenceTimeMs: nowMs });
  assert(emptyResult.dataQuality === 'insufficient', 'Empty workspace must have dataQuality: insufficient');
  assert(emptyResult.missingDataFlags.includes('No Historical Invoices'), 'Missing invoice flag must be set');
  assert(emptyResult.missingDataFlags.includes('No Expense Records'), 'Missing expense flag must be set');
  assert(emptyResult.missingDataFlags.includes('No Inventory Catalog'), 'Missing product catalog flag must be set');

  // ==========================================
  // Test 7: Strict Workspace Tenant Isolation
  // ==========================================
  const foreignResult = calculateTenantForecasts(mockRecords, 'other-foreign-workspace-id', { referenceTimeMs: nowMs });
  assert(foreignResult.scenarios[0].forecastedRevenue === 0, 'Foreign workspace must have 0 forecasted revenue');
  assert(foreignResult.scenarios[0].dataQuality === 'insufficient', 'Foreign workspace must not access test tenant records');
  assert(foreignResult.inventoryForecasts.length === 0, 'Foreign workspace must have 0 inventory forecasts');
  assert(foreignResult.cashFlowRisks.length === 0, 'Foreign workspace must have 0 cash flow risks');

  console.log('--- All Business Forecasting Tests Passed Successfully! ---');
}

runTests().catch(err => {
  console.error('Tests Failed:', err);
  process.exit(1);
});
