/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora trusted server-side account & workspace deletion.
 *
 * SECURITY MODEL:
 * - Browsers can never delete users/workspaces (firestore.rules: `allow delete: if false`).
 * - Deletion runs here with the Admin SDK, ONLY for a verified Firebase ID token that was
 *   issued by a RECENT interactive sign-in (re-authentication), and only for the workspace owner.
 * - A minimal tombstone (ids + timestamp, no business data) is kept for audit/legal purposes.
 */

import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { getFirebaseAdminApp } from '../security/serverAuth.ts';
import { NexvoraAppError } from '../lib/errors.ts';

export { REAUTH_MAX_AGE_SEC, assertRecentAuth } from '../security/reauth.ts';

let testDb: Firestore | null = null;
export function setAccountDeletionDbForTests(db: Firestore | null) {
  testDb = db;
}
function getDb(): Firestore {
  return testDb || getFirestore(getFirebaseAdminApp(), firebaseConfig.firestoreDatabaseId);
}

export interface DeleteWorkspaceResult {
  workspaceId: string;
  deleted: true;
}

/** Permanently deletes a workspace and ALL its subcollections. Caller must have verified ownership + re-auth. */
export async function deleteWorkspaceServerSide(params: {
  workspaceId: string;
  ownerUid: string;
  confirmSlug: string;
}): Promise<DeleteWorkspaceResult> {
  const db = getDb();
  const ref = db.collection('workspaces').doc(params.workspaceId);
  const snap = await ref.get();
  if (!snap.exists) throw new NexvoraAppError('NOT_FOUND', 'Workspace does not exist.');
  const data = snap.data() || {};
  if (data.ownerId !== params.ownerUid) {
    throw new NexvoraAppError('RBAC_PERMISSION_DENIED', 'Only the workspace owner can delete it.');
  }
  if (!data.slug || String(data.slug) !== params.confirmSlug) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'Confirmation slug does not match this workspace.');
  }

  await db.recursiveDelete(ref);

  // If this was the user's active workspace, clear the pointer.
  const userRef = db.collection('users').doc(params.ownerUid);
  const userSnap = await userRef.get();
  if (userSnap.exists && userSnap.data()?.activeWorkspaceId === params.workspaceId) {
    await userRef.set({ activeWorkspaceId: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }

  await db.collection('deletionTombstones').doc(`ws_${params.workspaceId}`).set({
    kind: 'workspace',
    workspaceId: params.workspaceId,
    ownerUid: params.ownerUid,
    deletedAt: FieldValue.serverTimestamp(),
  });

  return { workspaceId: params.workspaceId, deleted: true };
}

export interface DeleteAccountResult {
  uid: string;
  deletedWorkspaceIds: string[];
  removedMembershipCount: number;
}

/**
 * Permanently deletes the user's identity.
 * - Workspaces the user owns that have OTHER active members block deletion (409) unless
 *   `deleteOwnedWorkspaces` is true, which deletes them with all data.
 *   (Ownership transfer is a Phase 2 feature; until then the owner must delete or remove members.)
 * - Memberships in other people's workspaces are removed.
 * - users/{uid} profile and the Firebase Auth user are deleted.
 */
export async function deleteAccountServerSide(params: {
  uid: string;
  deleteOwnedWorkspaces: boolean;
}): Promise<DeleteAccountResult> {
  const db = getDb();

  const owned = await db.collection('workspaces').where('ownerId', '==', params.uid).get();
  const blocking: string[] = [];
  for (const ws of owned.docs) {
    const members = await ws.ref.collection('members').where('status', '==', 'active').get();
    const others = members.docs.filter((m) => m.id !== params.uid);
    if (others.length > 0) blocking.push(ws.id);
  }
  if ((blocking.length > 0 || owned.size > 0) && !params.deleteOwnedWorkspaces) {
    throw new NexvoraAppError(
      'VALIDATION_ERROR',
      `OWNED_WORKSPACES_EXIST: you own ${owned.size} workspace(s)` +
        (blocking.length ? ` (${blocking.length} with other active members)` : '') +
        '. Confirm that they should be permanently deleted, or delete them first.'
    );
  }

  const deletedWorkspaceIds: string[] = [];
  for (const ws of owned.docs) {
    await db.recursiveDelete(ws.ref);
    await db.collection('deletionTombstones').doc(`ws_${ws.id}`).set({
      kind: 'workspace',
      workspaceId: ws.id,
      ownerUid: params.uid,
      deletedAt: FieldValue.serverTimestamp(),
      viaAccountDeletion: true,
    });
    deletedWorkspaceIds.push(ws.id);
  }

  // Remove memberships in workspaces owned by others.
  let removedMembershipCount = 0;
  const memberships = await db.collectionGroup('members').where('userId', '==', params.uid).get();
  for (const m of memberships.docs) {
    await m.ref.delete();
    removedMembershipCount++;
  }

  await db.recursiveDelete(db.collection('users').doc(params.uid));
  await getAuth(getFirebaseAdminApp()).deleteUser(params.uid);

  await db.collection('deletionTombstones').doc(`user_${params.uid}`).set({
    kind: 'user',
    uid: params.uid,
    deletedAt: FieldValue.serverTimestamp(),
    deletedWorkspaceCount: deletedWorkspaceIds.length,
  });

  return { uid: params.uid, deletedWorkspaceIds, removedMembershipCount };
}
