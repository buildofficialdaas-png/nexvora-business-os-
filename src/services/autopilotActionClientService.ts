/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, collection, doc, setDoc, getDocs, query, updateDoc, auth } from '../lib/firebase';
import { type TenantSecurityContext, type AutopilotAction, type AutopilotActionStatus } from '../types/domain';
import { assertTenantIsolation } from '../security/primitives';
import { handleFirestoreError, OperationType } from '../lib/errors';

/**
 * Fetches all actions for a workspace.
 */
export async function getWorkspaceActions(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string
): Promise<AutopilotAction[]> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const actionsRef = collection(db, 'workspaces', targetWorkspaceId, 'autopilot_actions');
  const q = query(actionsRef);

  try {
    const snap = await getDocs(q);
    return snap.docs.map(doc => doc.data() as AutopilotAction);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `workspaces/${targetWorkspaceId}/autopilot_actions`);
    return [];
  }
}

/**
 * Approves a sensitive action.
 */
export async function approveAction(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  actionId: string
): Promise<void> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const actionRef = doc(db, 'workspaces', targetWorkspaceId, 'autopilot_actions', actionId);
  const now = new Date().toISOString();

  try {
    await updateDoc(actionRef, {
      status: 'Approved',
      approvedBy: ctx.actorUid,
      approvedAt: now,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaces/${targetWorkspaceId}/autopilot_actions/${actionId}`);
  }
}

export async function triggerActionExecution(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  actionId: string
): Promise<any> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in to execute actions.');
  }

  const res = await fetch('/api/v1/autopilot/execute-action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'x-nexvora-workspace-id': targetWorkspaceId,
    },
    body: JSON.stringify({
      workspaceId: targetWorkspaceId,
      actionId,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || 'Failed to trigger action execution.');
  }

  return data.result;
}
