/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { WorkspaceRecord } from '../types/domain';
import { roundToTwoDecimals } from '../lib/indiaBusiness';

export interface GrowthScenario {
  id: 'optimistic' | 'conservative' | 'aggressive' | 'base';
  label: string;
  revenueMultiplier: number; // 1.05 = 5% growth
  costMultiplier: number;
}

export interface ScenarioResult {
  scenario: GrowthScenario;
  projectedRevenue: number;
  projectedExpenses: number;
  projectedProfit: number;
}

/**
 * Prescriptive growth engine: calculates future P&L impacts based on business variables.
 * Designed for Indian SME scenario modeling (e.g., Festival Season vs. Off-Season).
 */
export function simulateGrowthScenario(
  records: WorkspaceRecord[],
  scenario: GrowthScenario
): ScenarioResult {
  const invoices = records.filter((r) => r.module === 'invoice' && r.status !== 'Cancelled');
  const expenses = records.filter((r) => r.module === 'expense' || r.module === 'vendor_bill');

  const baseRevenue = invoices.reduce((acc, r) => acc + (r.amount || 0), 0);
  const baseExpenses = expenses.reduce((acc, r) => acc + (r.amount || 0), 0);

  const projectedRevenue = roundToTwoDecimals(baseRevenue * scenario.revenueMultiplier);
  const projectedExpenses = roundToTwoDecimals(baseExpenses * scenario.costMultiplier);
  const projectedProfit = roundToTwoDecimals(projectedRevenue - projectedExpenses);

  return {
    scenario,
    projectedRevenue,
    projectedExpenses,
    projectedProfit,
  };
}
