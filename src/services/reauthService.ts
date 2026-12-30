/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Client helper for destructive actions: forces a fresh interactive sign-in and returns a
 * fresh ID token (its `auth_time` is what the server checks).
 */
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

export async function reauthenticateAndGetToken(password?: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('You are signed out. Please sign in again.');
  const providers = user.providerData.map((p) => p.providerId);

  if (providers.includes('google.com')) {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  } else if (providers.includes('password') && user.email) {
    if (!password) throw new Error('Please enter your password to confirm.');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } else {
    throw new Error(
      'Re-authentication for this sign-in method (e.g. phone-only) is not supported yet. Link Google or email/password in Settings first, then retry.'
    );
  }
  return user.getIdToken(true);
}

export function userNeedsPassword(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  const providers = user.providerData.map((p) => p.providerId);
  return !providers.includes('google.com') && providers.includes('password');
}
