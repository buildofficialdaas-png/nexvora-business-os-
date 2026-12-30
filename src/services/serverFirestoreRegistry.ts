/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { WorkspaceRecord, AutopilotAction } from '../types/domain';

export interface ServerNotificationWrite {
  type: 'set' | 'update';
  notificationId: string;
  payload: WorkspaceRecord | Partial<WorkspaceRecord>;
}

export interface ServerNotificationWriteResult {
  upsertedCount: number;
  resolvedCount: number;
  skippedPreservedCount: number;
}

/**
 * ServerFirestoreProvider defines the trusted server-side Firestore read/write
 * interface for scheduled Autopilot background operations.
 */
export interface ServerFirestoreProvider {
  readWorkspaceRecords(workspaceId: string): Promise<WorkspaceRecord[]>;
  readNotification(workspaceId: string, notificationId: string): Promise<WorkspaceRecord | null>;
  writeBatchNotifications(
    workspaceId: string,
    writes: ServerNotificationWrite[]
  ): Promise<ServerNotificationWriteResult>;
  readActions(workspaceId: string): Promise<AutopilotAction[]>;
  readProposals(workspaceId: string): Promise<any[]>;
  readAction(workspaceId: string, actionId: string): Promise<AutopilotAction | null>;
  writeBatchActions(
    workspaceId: string,
    actions: AutopilotAction[]
  ): Promise<void>;
  updateAction(
    workspaceId: string,
    actionId: string,
    updates: Partial<AutopilotAction>
  ): Promise<void>;
  updateRecord(
    workspaceId: string,
    recordId: string,
    updates: Partial<WorkspaceRecord>
  ): Promise<void>;
  writeSubcollectionRecord(
    workspaceId: string,
    subcollection: string,
    recordId: string,
    data: any
  ): Promise<void>;
}

let activeServerFirestoreProvider: ServerFirestoreProvider | null = null;

export function setServerFirestoreProvider(provider: ServerFirestoreProvider | null): void {
  activeServerFirestoreProvider = provider;
}

export function getServerFirestoreProvider(): ServerFirestoreProvider | null {
  return activeServerFirestoreProvider;
}

export function isServerFirestoreConfigured(): boolean {
  return activeServerFirestoreProvider !== null;
}
