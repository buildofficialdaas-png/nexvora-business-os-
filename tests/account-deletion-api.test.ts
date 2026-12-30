/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Phase 1: account/workspace deletion endpoints must demand ownership + recent re-authentication
 * BEFORE touching any data.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createExpressApp } from '../server.ts';
import { setServerAuthTestOverrides, type VerifiedUserIdentity } from '../src/security/serverAuth.ts';
import type { WorkspaceRole } from '../src/types/domain.ts';

const WS = 'ws-delete-test-01';
const OWNER = 'usr-owner-del';
const MEMBER = 'usr-member-del';

describe('Phase 1 — deletion endpoints', () => {
  let server: Server;
  let baseUrl = '';
  const nowSec = () => Math.floor(Date.now() / 1000);

  before(async () => {
    setServerAuthTestOverrides(
      async (token: string): Promise<VerifiedUserIdentity | null> => {
        if (token === 'owner-fresh') return { uid: OWNER, emailVerified: true, authTimeSec: nowSec() - 10 };
        if (token === 'owner-stale') return { uid: OWNER, emailVerified: true, authTimeSec: nowSec() - 3600 };
        if (token === 'member-fresh') return { uid: MEMBER, emailVerified: true, authTimeSec: nowSec() - 10 };
        return null;
      },
      async (uid: string, workspaceId: string): Promise<{ role: WorkspaceRole; ownerId: string; isReadOnly: boolean } | null> => {
        if (workspaceId !== WS) return null;
        if (uid === OWNER) return { role: 'owner', ownerId: OWNER, isReadOnly: false };
        if (uid === MEMBER) return { role: 'admin', ownerId: OWNER, isReadOnly: false };
        return null;
      }
    );
    const app = await createExpressApp({ forceProductionStatic: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    setServerAuthTestOverrides(null, null);
    server?.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const post = (path: string, token: string | null, body: unknown, workspace = true) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(workspace ? { 'x-nexvora-workspace-id': WS } : {}),
      },
      body: JSON.stringify(body),
    });

  it('rejects unauthenticated calls', async () => {
    assert.equal((await post('/api/v1/account/delete', null, { confirm: 'DELETE' }, false)).status, 401);
    assert.equal((await post('/api/v1/workspaces/delete', null, { confirmSlug: 'x' })).status, 401);
  });

  it('workspace delete: non-owner admin is forbidden', async () => {
    const res = await post('/api/v1/workspaces/delete', 'member-fresh', { confirmSlug: 'x' });
    assert.equal(res.status, 403);
  });

  it('workspace delete: owner with a STALE sign-in must re-authenticate (401 REAUTH_REQUIRED)', async () => {
    const res = await post('/api/v1/workspaces/delete', 'owner-stale', { confirmSlug: 'x' });
    assert.equal(res.status, 401);
    assert.match((await res.json()).error.message, /REAUTH_REQUIRED/);
  });

  it('account delete: stale sign-in is rejected; missing confirm is rejected', async () => {
    const stale = await post('/api/v1/account/delete', 'owner-stale', { confirm: 'DELETE' }, false);
    assert.equal(stale.status, 401);
    const noConfirm = await post('/api/v1/account/delete', 'owner-fresh', {}, false);
    assert.equal(noConfirm.status, 400);
  });
});
