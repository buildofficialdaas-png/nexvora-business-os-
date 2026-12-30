/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, collection, doc, setDoc, getDocs, query, where, updateDoc } from '../lib/firebase.ts';
import { type TenantSecurityContext } from '../types/domain.ts';
import { assertTenantIsolation } from '../security/primitives.ts';
import { handleFirestoreError, OperationType } from '../lib/errors.ts';

export type ProposalStatus = 'Proposed' | 'Approved' | 'Rejected';
export type ProposalType = 'threshold_adjustment' | 'priority_override';

export interface ImprovementProposal {
  id: string;
  workspaceId: string;
  status: ProposalStatus;
  proposalType: ProposalType;
  parameter: string;
  newValue: number | string;
  reasoningGap: string;
  evidenceTraceId: string;
  createdAt: string;
}

/**
 * Creates an autonomous improvement proposal.
 */
export async function proposeImprovement(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  proposal: Omit<ImprovementProposal, 'id' | 'workspaceId' | 'status' | 'createdAt'>
): Promise<ImprovementProposal> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const id = `prop_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const nowIso = new Date().toISOString();

  const newProposal: ImprovementProposal = {
    id,
    workspaceId: targetWorkspaceId,
    status: 'Proposed',
    ...proposal,
    createdAt: nowIso,
  };

  const propRef = doc(db, 'workspaces', targetWorkspaceId, 'improvement_proposals', id);

  try {
    await setDoc(propRef, newProposal);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${targetWorkspaceId}/improvement_proposals/${id}`);
  }

  return newProposal;
}

/**
 * Approves or rejects a proposal.
 */
export async function updateProposalStatus(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  proposalId: string,
  status: ProposalStatus
): Promise<void> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const propRef = doc(db, 'workspaces', targetWorkspaceId, 'improvement_proposals', proposalId);

  try {
    await updateDoc(propRef, { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaces/${targetWorkspaceId}/improvement_proposals/${proposalId}`);
  }
}

/**
 * Fetches all proposals for a workspace.
 */
export async function getWorkspaceProposals(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string
): Promise<ImprovementProposal[]> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const propsRef = collection(db, 'workspaces', targetWorkspaceId, 'improvement_proposals');
  const q = query(propsRef);

  try {
    const snap = await getDocs(q);
    return snap.docs.map(doc => doc.data() as ImprovementProposal);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `workspaces/${targetWorkspaceId}/improvement_proposals`);
    return [];
  }
}

/**
 * Fetches approved parameters for a workspace.
 */
export async function getApprovedParameters(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  provider?: { readProposals(workspaceId: string): Promise<ImprovementProposal[]> }
): Promise<Record<string, any>> {
  let proposals: ImprovementProposal[] = [];
  
  if (provider) {
    proposals = await provider.readProposals(targetWorkspaceId);
  } else {
    proposals = await getWorkspaceProposals(ctx, targetWorkspaceId);
  }

  const params: Record<string, any> = {};
  
  // Sort by createdAt so latest ones override
  proposals
    .filter(p => p.status === 'Approved')
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .forEach(p => {
      params[p.parameter] = p.newValue;
    });

  return params;
}
