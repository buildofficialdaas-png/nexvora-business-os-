# Nexvora — Founder Control Center Bootstrap Documentation

## Executive Overview & Zero-Trust Governance Model

In Nexvora's multi-tenant architecture, **platform super-admin authority** (`platform_owner`) is completely decoupled from workspace roles (`owner`, `admin`, `manager`, `staff`, `viewer`).

### Core Security Guarantees:
1. **Zero Public Escalation:** Public registration forms (`/signup`) or onboarding flows **NEVER** grant `platform_owner` authority. All standard signups create tenant-isolated workspace accounts.
2. **Dual-Gate Authorization:** Server-side API protection requires both:
   - Cryptographic verification of Firebase ID tokens using the Firebase Admin SDK (`verifyFirebaseIdToken`).
   - Active, active-status records in `/admins/{uid}` Firestore document or Firebase Auth Custom Claims (`admin: true`).
3. **Fail-Closed Security:** Rejection with HTTP 403 `PLATFORM_SUPER_ADMIN_REQUIRED` if a caller tries to execute platform admin routes without pre-verified founder authority.

---

## Step-by-Step Founder Authorization Guide

### Step 1: Obtain Your Firebase Auth UID
1. Sign in to your authorized developer account in the Nexvora frontend or create your identity via Firebase Authentication.
2. Open **Firebase Console** -> **Authentication** -> **Users**.
3. Locate your user record and copy the **UID** string (e.g., `uK8x9P1qL2m3N4o5P6q7R8s9T0u1`).

---

### Step 2: Perform a Dry-Run Validation
Run the provided CLI utility in `--dry-run` mode to verify UID existence and project mapping without writing any live database changes:

```bash
npx tsx scripts/bootstrapPlatformAdmin.ts --uid="YOUR_FIREBASE_AUTH_UID" --dry-run
```

**Expected Output:**
```text
[SECURITY NOTICE] Verifying UID existence confirms Firebase Auth account presence...
[DRY-RUN] Validation succeeded for UID: YOUR_FIREBASE_AUTH_UID (founder@nexvora.local)
[DRY-RUN] Would set Firebase Auth Custom Claim: admin = true
[DRY-RUN] Would write Firestore document to /admins/YOUR_FIREBASE_AUTH_UID with status = 'active'
[DRY-RUN SUCCESS] Dry run completed safely. No changes made.
```

---

### Step 3: Execute Live Founder Provisioning
After confirming the dry-run output, execute live provisioning by providing the `--confirm` flag:

```bash
npx tsx scripts/bootstrapPlatformAdmin.ts --uid="YOUR_FIREBASE_AUTH_UID" --confirm
```

**What This Action Does:**
1. Verifies the user exists in Firebase Auth and is not disabled.
2. Writes an authoritative document to `admins/{uid}` in Firestore (`status: 'active'`, `role: 'super_admin'`).
3. Attaches custom claim `admin: true` to the user's Firebase Auth ID token.

---

### Step 4: Accessing the Founder Control Center
1. Sign in to the Nexvora web application using your authorized founder credentials.
2. Open the sidebar navigation under **Tenant Governance** -> **Founder Control Center**.
3. The server will verify your Bearer ID token against `requirePlatformSuperAdmin()`, unlocking live platform telemetry, workspace management, manual payment verification, and global AI controls.

---

## Environment Variable Method (Alternative / Cloud Run)

For automated Cloud Run deployments, set the `FOUNDER_ADMIN_UID` (or `FOUNDER_UID`) environment variable in your server configuration:

```env
FOUNDER_ADMIN_UID="YOUR_FIREBASE_AUTH_UID"
# or FOUNDER_UID="YOUR_FIREBASE_AUTH_UID"
```

When configured, the Express server middleware `verifyPlatformSuperAdmin()` automatically recognizes both `FOUNDER_ADMIN_UID` and `FOUNDER_UID` as authorized platform super-admins for all privileged founder endpoints.

---

## Admin Revocation Procedure

To immediately revoke platform super-admin privileges for an account:

```bash
# Set admin document status to 'revoked'
gcloud firestore documents update "admins/TARGET_UID" \
  --database="ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce" \
  --project="gen-lang-client-0897075558" \
  --values-json='{"status":{"stringValue":"revoked"},"active":{"booleanValue":false}}'
```

Upon revocation, any subsequent platform admin request from that UID fails closed immediately with HTTP 403 `PLATFORM_SUPER_ADMIN_REQUIRED`.
