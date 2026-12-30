/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getFirestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp } from '../security/serverAuth.ts';
import firebaseConfig from '../../firebase-applet-config.json';
import type { WorkspaceRecord, AutopilotAction } from '../types/domain';
import type { 
  ServerFirestoreProvider, 
  ServerNotificationWrite, 
  ServerNotificationWriteResult 
} from './serverFirestoreRegistry.ts';

/**
 * Production implementation of ServerFirestoreProvider using firebase-admin.
 * Authorized via Cloud Run Service Account or FIREBASE_CONFIG env.
 */
export class AdminFirestoreProvider implements ServerFirestoreProvider {
  private db;

  constructor() {
    const app = getFirebaseAdminApp();
    this.db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }

  async readWorkspaceRecords(workspaceId: string): Promise<WorkspaceRecord[]> {
    const snapshot = await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('records')
      .get();
    
    return snapshot.docs.map(doc => doc.data() as WorkspaceRecord);
  }

  async readNotification(workspaceId: string, notificationId: string): Promise<WorkspaceRecord | null> {
    const doc = await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('records')
      .doc(notificationId)
      .get();
    
    if (!doc.exists) return null;
    return doc.data() as WorkspaceRecord;
  }

  async writeBatchNotifications(
    workspaceId: string,
    writes: ServerNotificationWrite[]
  ): Promise<ServerNotificationWriteResult> {
    const batch = this.db.batch();
    const wsRef = this.db.collection('workspaces').doc(workspaceId);
    let upsertedCount = 0;
    let resolvedCount = 0;

    for (const write of writes) {
      const docRef = wsRef.collection('records').doc(write.notificationId);
      if (write.type === 'set') {
        batch.set(docRef, write.payload, { merge: true });
        upsertedCount++;
      } else {
        batch.update(docRef, write.payload);
        resolvedCount++;
      }
    }

    await batch.commit();
    return { upsertedCount, resolvedCount, skippedPreservedCount: 0 };
  }

  async readActions(workspaceId: string): Promise<AutopilotAction[]> {
    const snapshot = await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('autopilot_actions')
      .get();
    
    return snapshot.docs.map(doc => doc.data() as AutopilotAction);
  }

  async readProposals(workspaceId: string): Promise<any[]> {
    const snapshot = await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('autopilot_proposals')
      .get();
    
    return snapshot.docs.map(doc => doc.data());
  }

  async readAction(workspaceId: string, actionId: string): Promise<AutopilotAction | null> {
    const doc = await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('autopilot_actions')
      .doc(actionId)
      .get();
    
    if (!doc.exists) return null;
    return doc.data() as AutopilotAction;
  }

  async writeBatchActions(
    workspaceId: string,
    actions: AutopilotAction[]
  ): Promise<void> {
    const batch = this.db.batch();
    const wsRef = this.db.collection('workspaces').doc(workspaceId);

    for (const action of actions) {
      const docRef = wsRef.collection('autopilot_actions').doc(action.actionId);
      batch.set(docRef, action, { merge: true });
    }

    await batch.commit();
  }

  async updateAction(
    workspaceId: string,
    actionId: string,
    updates: Partial<AutopilotAction>
  ): Promise<void> {
    await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('autopilot_actions')
      .doc(actionId)
      .set(updates, { merge: true });
  }

  async updateRecord(
    workspaceId: string,
    recordId: string,
    updates: Partial<WorkspaceRecord>
  ): Promise<void> {
    await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection('records')
      .doc(recordId)
      .set(updates, { merge: true });
  }

  async writeSubcollectionRecord(
    workspaceId: string,
    subcollection: string,
    recordId: string,
    data: any
  ): Promise<void> {
    await this.db
      .collection('workspaces')
      .doc(workspaceId)
      .collection(subcollection)
      .doc(recordId)
      .set(data, { merge: true });
  }
}
