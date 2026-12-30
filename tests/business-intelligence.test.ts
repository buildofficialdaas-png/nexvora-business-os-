/**
 * Business Intelligence Service Tests
 * Verifies trend math, insight generation, and workspace isolation.
 */

import {
  calculateFinancialTrends,
  generateStrategicInsights,
  aggregateMonthlyData,
} from '../src/services/businessIntelligenceService.ts';
import { WorkspaceRecord } from '../src/types/domain.ts';

// Mocking some simple assertions since we are using tsx directly
function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runTests() {
  console.log('--- Starting Business Intelligence Service Tests ---');

  const workspaceId = 'ws-test-123';
  const ownerId = 'owner-456';
  const now = new Date('2026-10-01');
  const nowMs = now.getTime();

  const mockRecords: WorkspaceRecord[] = [
    // Current Month (Oct 2026)
    {
      recordId: 'r1',
      workspaceId,
      ownerId,
      module: 'invoice',
      code: 'INV-001',
      title: 'Sales',
      subtitle: '',
      status: 'Paid',
      category: 'Sales',
      priority: 'Medium',
      amount: 10000,
      taxAmount: 1800,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: 'Customer A',
      partyEmail: '',
      referenceCode: '',
      dateIso: '2026-10-05',
      notes: '',
    },
    {
      recordId: 'e1',
      workspaceId,
      ownerId,
      module: 'expense',
      code: 'EXP-001',
      title: 'Rent',
      subtitle: '',
      status: 'Paid',
      category: 'Rent',
      priority: 'Medium',
      amount: 5000,
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: 'Landlord',
      partyEmail: '',
      referenceCode: '',
      dateIso: '2026-10-01',
      notes: '',
    },
    // Previous Month (Sept 2026)
    {
      recordId: 'r2',
      workspaceId,
      ownerId,
      module: 'invoice',
      code: 'INV-002',
      title: 'Sales',
      subtitle: '',
      status: 'Paid',
      category: 'Sales',
      priority: 'Medium',
      amount: 20000, // Revenue Drop! (10k vs 20k)
      taxAmount: 3600,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: 'Customer B',
      partyEmail: '',
      referenceCode: '',
      dateIso: '2026-09-15',
      notes: '',
    },
    {
      recordId: 'e2',
      workspaceId,
      ownerId,
      module: 'expense',
      code: 'EXP-002',
      title: 'Marketing',
      subtitle: '',
      status: 'Paid',
      category: 'Marketing',
      priority: 'Medium',
      amount: 2000, // Expense Spike! (5k vs 2k)
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: 'Ad Agency',
      partyEmail: '',
      referenceCode: '',
      dateIso: '2026-09-10',
      notes: '',
    },
    // Another Workspace (Isolation Test)
    {
      recordId: 'r3',
      workspaceId: 'other-ws',
      ownerId: 'other-owner',
      module: 'invoice',
      code: 'INV-999',
      title: 'Other Sales',
      subtitle: '',
      status: 'Paid',
      category: 'Sales',
      priority: 'Medium',
      amount: 50000,
      taxAmount: 9000,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: 'Other Customer',
      partyEmail: '',
      referenceCode: '',
      dateIso: '2026-10-10',
      notes: '',
    },
    // Inventory (Low Stock Test)
    {
      recordId: 'p1', workspaceId, ownerId, module: 'product', code: 'P1', title: 'Product 1', subtitle: '', status: 'Active', category: 'Stock', priority: 'Medium', amount: 0, taxAmount: 0, quantity: 0, minThreshold: 5, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-10-01', notes: ''
    },
    {
      recordId: 'p2', workspaceId, ownerId, module: 'product', code: 'P2', title: 'Product 2', subtitle: '', status: 'Active', category: 'Stock', priority: 'Medium', amount: 0, taxAmount: 0, quantity: 0, minThreshold: 5, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-10-01', notes: ''
    },
    {
      recordId: 'p3', workspaceId, ownerId, module: 'product', code: 'P3', title: 'Product 3', subtitle: '', status: 'Active', category: 'Stock', priority: 'Medium', amount: 0, taxAmount: 0, quantity: 0, minThreshold: 5, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-10-01', notes: ''
    },
    {
      recordId: 'p4', workspaceId, ownerId, module: 'product', code: 'P4', title: 'Product 4', subtitle: '', status: 'Active', category: 'Stock', priority: 'Medium', amount: 0, taxAmount: 0, quantity: 0, minThreshold: 5, balance: 0, partyName: '', partyEmail: '', referenceCode: '', dateIso: '2026-10-01', notes: ''
    },
  ];

  // Test 1: Trend Math
  const trends = calculateFinancialTrends(mockRecords.filter(r => r.workspaceId === workspaceId), nowMs);
  const revTrend = trends.find(t => t.label === 'Monthly Revenue');
  const expTrend = trends.find(t => t.label === 'Monthly Expenses');

  assert(revTrend?.currentValue === 10000, 'Current revenue should be 10000');
  assert(revTrend?.previousValue === 20000, 'Previous revenue should be 20000');
  assert(revTrend?.changePct === -50, 'Revenue drop should be 50%');
  assert(revTrend?.trend === 'down', 'Revenue trend should be down');
  assert(revTrend?.isPositive === false, 'Revenue drop should be marked as negative');

  assert(expTrend?.currentValue === 5000, 'Current expenses should be 5000');
  assert(expTrend?.previousValue === 2000, 'Previous expenses should be 2000');
  assert(expTrend?.changePct === 150, 'Expense spike should be 150%');
  assert(expTrend?.trend === 'up', 'Expense trend should be up');
  assert(expTrend?.isPositive === false, 'Expense spike should be marked as negative');

  // Test 2: Strategic Insights Generation
  const insights = generateStrategicInsights(mockRecords, workspaceId, { referenceTimeMs: nowMs });
  
  assert(insights.length >= 3, 'Should generate at least 3 insights (Revenue, Expense, Inventory)');
  
  const revInsight = insights.find(i => i.category === 'revenue');
  assert(!!revInsight, 'Should detect revenue contraction');
  assert(revInsight?.severity === 'high', 'Revenue contraction should be high severity');

  const expInsight = insights.find(i => i.category === 'expense');
  assert(!!expInsight, 'Should detect expense spike');

  const invInsight = insights.find(i => i.category === 'inventory');
  assert(!!invInsight, 'Should detect inventory risk');
  assert(!!invInsight?.title.includes('Critical Inventory'), 'Inventory insight title should be correct');


  // Test 3: Workspace Isolation
  const otherWsInsights = generateStrategicInsights(mockRecords, 'other-ws', { referenceTimeMs: nowMs });
  assert(otherWsInsights.length === 0, 'Other workspace should have no insights due to lack of historical data');

  // Test 4: Monthly Aggregation
  const monthlyData = aggregateMonthlyData(mockRecords.filter(r => r.workspaceId === workspaceId), 'invoice', 3, nowMs);
  assert(monthlyData.length === 3, 'Should aggregate 3 months of data');
  assert(monthlyData[monthlyData.length - 1].value === 10000, 'Oct revenue should be 10000');
  assert(monthlyData[monthlyData.length - 2].value === 20000, 'Sept revenue should be 20000');

  console.log('--- All Business Intelligence Tests Passed! ---');
}

runTests().catch(err => {
  console.error('Tests Failed:', err);
  process.exit(1);
});
