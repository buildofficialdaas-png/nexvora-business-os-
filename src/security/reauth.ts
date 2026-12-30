/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Dependency-free re-authentication freshness check for destructive actions.
 */

/** Maximum age of the user's last interactive sign-in for destructive actions. */
export const REAUTH_MAX_AGE_SEC = 5 * 60;

export class ReauthRequiredError extends Error {
  public readonly code = 'AUTH_REQUIRED' as const;
  constructor() {
    super('REAUTH_REQUIRED: please sign in again to confirm this action.');
    this.name = 'ReauthRequiredError';
  }
}

export function assertRecentAuth(authTimeSec: number | undefined, nowMs: number = Date.now()): void {
  if (typeof authTimeSec !== 'number' || !Number.isFinite(authTimeSec)) throw new ReauthRequiredError();
  // Reject stale sign-ins AND implausible future timestamps.
  const ageSec = nowMs / 1000 - authTimeSec;
  if (ageSec > REAUTH_MAX_AGE_SEC || ageSec < -60) throw new ReauthRequiredError();
}
