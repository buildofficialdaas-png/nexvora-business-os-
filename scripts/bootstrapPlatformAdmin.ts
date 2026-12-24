/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora Platform Super-Admin Bootstrap Utility
 * Safely provisions or verifies platform super-admin privileges for an explicitly supplied,
 * pre-verified Firebase Auth UID using Firebase Admin SDK.
 *
 * Usage:
 *   npx tsx scripts/bootstrapPlatformAdmin.ts --uid=<verified_firebase_auth_uid>
 */

import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'node:fs';
import path from 'node:path';

function getFirebaseConfig() {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('Missing firebase-applet-config.json file.');
  }
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

export interface BootstrapOptions {
  dryRun?: boolean;
  confirm?: boolean;
}

export async function bootstrapPlatformAdmin(
  targetUid: string,
  options?: BootstrapOptions
) {
  const cleanUid = (targetUid || '').trim();
  if (!cleanUid || !/^[a-zA-Z0-9_-]+$/.test(cleanUid) || cleanUid.length < 3 || cleanUid.length > 128) {
    throw new Error('INVALID_UID: A valid Firebase Auth UID (3–128 alphanumeric characters) is required.');
  }

  const config = getFirebaseConfig();

  // Validate target project ID is valid and not a placeholder
  if (!config.projectId || config.projectId === 'remixed-project-id' || typeof config.projectId !== 'string') {
    throw new Error('UNCONFIGURED_PROJECT: Cannot bootstrap on unconfigured or placeholder Firebase project ID.');
  }

  const isDryRun = Boolean(options?.dryRun);
  const isConfirmed = Boolean(options?.confirm);

  if (!isDryRun && !isConfirmed) {
    throw new Error(
      'CONFIRMATION_REQUIRED: Modifying live Firebase Auth custom claims and writing super-admin documents requires explicit confirmation (--confirm or --yes flag).'
    );
  }

  if (getApps().length === 0) {
    initializeApp({
      projectId: config.projectId,
    });
  }
  const app = getApp();
  const auth = getAuth(app);
  const firestore = getFirestore(app, config.firestoreDatabaseId);

  // 1. Verify user exists in Firebase Auth
  const userRecord = await auth.getUser(cleanUid);
  if (!userRecord || !userRecord.uid) {
    throw new Error(`USER_NOT_FOUND: Firebase Auth user "${cleanUid}" does not exist.`);
  }

  if (userRecord.disabled === true) {
    throw new Error(`USER_DISABLED: Firebase Auth user "${cleanUid}" is disabled and cannot be granted admin rights.`);
  }

  const nowIso = new Date().toISOString();
  const docPath = `admins/${cleanUid}`;

  // Log Security Ownership Disclaimer
  console.log(`\n[SECURITY NOTICE] Verifying UID existence confirms Firebase Auth account presence,`);
  console.log(`[SECURITY NOTICE] but DOES NOT prove identity ownership. Operators MUST independently verify`);
  console.log(`[SECURITY NOTICE] that UID "${cleanUid}" belongs to the intended owner before provisioning.\n`);

  if (isDryRun) {
    console.log(`[DRY-RUN] Validation succeeded for UID: ${cleanUid} (${userRecord.email || 'no email'})`);
    console.log(`[DRY-RUN] Would set Firebase Auth Custom Claim: admin = true`);
    console.log(`[DRY-RUN] Would write Firestore document to /${docPath} with status = 'active'`);
    return {
      success: true,
      dryRun: true,
      uid: cleanUid,
      email: userRecord.email || 'N/A',
      role: 'super_admin',
      customClaimSet: false,
      documentPath: docPath,
    };
  }

  // 2. Write immutable admin document in /admins/{uid}
  const adminRef = firestore.collection('admins').doc(cleanUid);
  
  await adminRef.set(
    {
      uid: cleanUid,
      email: userRecord.email || '',
      role: 'super_admin',
      status: 'active',
      active: true,
      updatedAt: nowIso,
      createdAt: nowIso,
      createdBy: 'bootstrap_cli_script',
    },
    { merge: true }
  );

  // 3. Set custom user claim 'admin: true'
  await auth.setCustomUserClaims(cleanUid, {
    ...userRecord.customClaims,
    admin: true,
  });

  return {
    success: true,
    dryRun: false,
    uid: cleanUid,
    email: userRecord.email || 'N/A',
    role: 'super_admin',
    customClaimSet: true,
    documentPath: docPath,
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  const uidArg = args.find((a) => a.startsWith('--uid='));
  const isDryRun = args.includes('--dry-run');
  const isConfirmed = args.includes('--confirm') || args.includes('--yes');

  if (!uidArg) {
    console.error('ERROR: --uid argument is required.\nExample: npx tsx scripts/bootstrapPlatformAdmin.ts --uid=USER_UID_123 --dry-run');
    process.exit(1);
  }

  const rawUid = uidArg.replace(/^--uid=/, '').trim();
  try {
    const res = await bootstrapPlatformAdmin(rawUid, { dryRun: isDryRun, confirm: isConfirmed });
    if (res.dryRun) {
      console.log(`[DRY-RUN SUCCESS] Dry run completed safely for UID: ${res.uid}. No changes made.`);
    } else {
      console.log(`[SUCCESS] Platform Super-Admin provisioned for UID: ${res.uid} (${res.email})`);
      console.log(`[INFO] Custom Claim 'admin: true' set and document written to ${res.documentPath}`);
    }
    process.exit(0);
  } catch (err: any) {
    console.error(`[FATAL] Bootstrap failed: ${err.message || String(err)}`);
    process.exit(1);
  }
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]).includes('bootstrapPlatformAdmin');

if (isDirectRun) {
  runCli();
}
