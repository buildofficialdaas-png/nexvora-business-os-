import { describe, expect, it } from 'vitest';
import { formatAppError, getAuthErrorCode } from '../lib/errors';

describe('formatAppError user-friendly translation', () => {
  it('translates Failed to fetch into a friendly network error message', () => {
    const res = formatAppError(new TypeError('Failed to fetch'));
    expect(res.code).toBe('NETWORK_ERROR');
    expect(res.title).toBe('Connection Interrupted');
    expect(res.message).toBe('Network error. Please check your internet connection and try again.');
  });

  it('translates auth/network-request-failed into a friendly network error message', () => {
    const res = formatAppError({ code: 'auth/network-request-failed', message: 'Firebase: Error (auth/network-request-failed).' });
    expect(res.code).toBe('NETWORK_ERROR');
    expect(res.message).toBe('Network error. Please check your internet connection and try again.');
  });

  it('translates Cloud Firestore offline JSON error into a friendly network message', () => {
    const jsonErr = JSON.stringify({
      error: 'Could not reach Cloud Firestore backend. Client is offline.',
      operationType: 'list',
      path: 'workspaces',
    });
    const res = formatAppError(new Error(jsonErr));
    expect(res.code).toBe('NETWORK_ERROR');
    expect(res.message).toBe('Network error. Please check your internet connection and try again.');
  });

  it('translates 429 rate-limit errors cleanly', () => {
    const res = formatAppError(new Error('429 RESOURCE_EXHAUSTED'));
    expect(res.code).toBe('RATE_LIMITED');
    expect(res.title).toBe('Too Many Requests');
  });

  it('extracts auth error codes from Error objects and Firebase error messages', () => {
    expect(getAuthErrorCode({ code: 'auth/operation-not-allowed' })).toBe('auth/operation-not-allowed');
    expect(getAuthErrorCode(new Error('Firebase: Error (auth/configuration-not-found).'))).toBe('auth/configuration-not-found');
    expect(getAuthErrorCode('Firebase: Error (auth/unauthorized-domain).')).toBe('auth/unauthorized-domain');
    expect(getAuthErrorCode(new Error('Generic failure'))).toBeNull();
  });

  it('translates auth/operation-not-allowed into a clear provider setup message', () => {
    const res = formatAppError(new Error('Firebase: Error (auth/operation-not-allowed).'));
    expect(res.code).toBe('auth/operation-not-allowed');
    expect(res.title).toBe('Sign-In Provider Not Enabled');
    expect(res.message).toContain('Firebase Console');
  });

  it('translates auth/configuration-not-found and auth/unauthorized-domain cleanly', () => {
    const configRes = formatAppError({ code: 'auth/configuration-not-found', message: 'Firebase: Error (auth/configuration-not-found).' });
    expect(configRes.code).toBe('auth/configuration-not-found');
    expect(configRes.title).toBe('Sign-In Provider Not Configured');

    const domainRes = formatAppError({ code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' });
    expect(domainRes.code).toBe('auth/unauthorized-domain');
    expect(domainRes.title).toBe('Domain Not Authorized');
  });
});
