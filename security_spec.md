# nexvora V1 — Zero-Trust Firestore Security Specification

## 1. Data Invariants

1. **Global Default Deny**: Any path not explicitly matched in `/databases/{database}/documents` is unconditionally denied (`allow read, write: if false;`).
2. **Email Verification Mandate**: Every read and write operation requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation (`/users/{userId}`)**: A user profile contains PII (`email`, `displayName`) and can ONLY be read (`get`), created, or updated by `request.auth.uid == userId` (or a verified platform admin). Collection listing (`list`) and deletion (`delete`) on `/users` are strictly prohibited.
4. **Tenant Ownership & Isolation (`/workspaces/{workspaceId}`)**:
   - A workspace can only be created when `incoming().ownerId == request.auth.uid`, `incoming().workspaceId == workspaceId`, `incoming().monthlyPriceInr == 289`, `incoming().trialDays == 100`, and `incoming().createdAt == request.time`.
   - `list` queries on `/workspaces` are strictly restricted to `resource.data.ownerId == request.auth.uid` with zero `get()` calls inside `allow list`.
   - `ownerId`, `workspaceId`, `planId`, `monthlyPriceInr`, `trialDays`, and `createdAt` are immortal (immutable) after workspace creation.
5. **Master Gate Relational Sync (`/workspaces/{workspaceId}/members/{memberId}`)**:
   - Subcollection operations verify parent workspace existence and ownership via `get(/databases/$(database)/documents/workspaces/$(workspaceId))`.
   - Membership revocation (`status == 'revoked'`) is a terminal state that cannot be mutated by non-admin users unless explicitly reinstated by the workspace owner.
6. **Owner-Only Billing Boundary (`/workspaces/{workspaceId}/billing/{billingId}`)**:
   - Billing and subscription records (`SubscriptionLedger`) can ONLY be read (`get`), created, or updated by the verified workspace owner (`ownerId == request.auth.uid` and parent workspace `ownerId == request.auth.uid`). Non-owner roles (`admin`, `manager`, `staff`, `viewer`) have zero access to `/billing`.
7. **Immutable Audit Trail (`/workspaces/{workspaceId}/auditLogs/{logId}`)**:
   - Audit logs can only be created when `actorId == request.auth.uid`, `workspaceId == workspaceId`, `createdAt == request.time`, and the parent workspace is owned by or includes the actor.
   - Audit logs can NEVER be updated or deleted (`allow update, delete: if false;`).

---

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Payload 1 — Unverified Email Spoofing (`UserProfile` Create)**:
   - Authenticated user with `email_verified: false` attempts to create `/users/user_1`.
   - Expected: `PERMISSION_DENIED`.
2. **Payload 2 — Cross-User PII Scrape (`UserProfile` Get/List)**:
   - Authenticated user `user_2` attempts `get(/users/user_1)` or `list(/users)`.
   - Expected: `PERMISSION_DENIED`.
3. **Payload 3 — Shadow Field Injection (`Workspace` Create)**:
   - User `user_1` creates `/workspaces/ws_1` with all valid fields plus an undeclared shadow field `"isEnterpriseOverride": true`.
   - Expected: `PERMISSION_DENIED` (blocked by `hasOnly`).
4. **Payload 4 — Identity Spoofing (`Workspace` Create with Forged `ownerId`)**:
   - User `user_1` attempts to create `/workspaces/ws_1` with `"ownerId": "victim_uid"`.
   - Expected: `PERMISSION_DENIED`.
5. **Payload 5 — Pricing Tampering (`Workspace` Create with Custom Price/Trial)**:
   - User `user_1` attempts to create `/workspaces/ws_1` with `"monthlyPriceInr": 0` or `"trialDays": 9999`.
   - Expected: `PERMISSION_DENIED`.
6. **Payload 6 — Immortal Field Mutation (`Workspace` Update of `ownerId` or `createdAt`)**:
   - Owner `user_1` attempts to update `ownerId` or `createdAt` on `/workspaces/ws_1`.
   - Expected: `PERMISSION_DENIED`.
7. **Payload 7 — Path Variable ID Poisoning (1.5KB Junk ID)**:
   - Attacker sends a 1,500-character document ID containing special characters to `/workspaces/{workspaceId}`.
   - Expected: `PERMISSION_DENIED` (blocked by `isValidId`).
8. **Payload 8 — Value Poisoning on Update (`Workspace` Update with Oversized Name)**:
   - Owner `user_1` updates `/workspaces/ws_1` with a 5,000-character `name` string on an allowed key.
   - Expected: `PERMISSION_DENIED` (blocked by `isValidWorkspace(incoming())` inside `allow update`).
9. **Payload 9 — Non-Owner Billing Access (`SubscriptionLedger` Read/Write by Manager/Admin)**:
   - Workspace member `user_2` (not owner) attempts `get` or `update` on `/workspaces/ws_1/billing/subscription`.
   - Expected: `PERMISSION_DENIED`.
10. **Payload 10 — Orphaned Subcollection Write (`WorkspaceMember` Create on Non-Existent Workspace)**:
    - User `user_1` attempts to create `/workspaces/ghost_ws/members/user_1` where `/workspaces/ghost_ws` does not exist.
    - Expected: `PERMISSION_DENIED` (blocked by Master Gate `exists`/`get`).
11. **Payload 11 — Audit Log Tampering (`AuditLog` Update or Delete)**:
    - Workspace owner `user_1` attempts to update or delete an existing audit log `/workspaces/ws_1/auditLogs/log_1`.
    - Expected: `PERMISSION_DENIED`.
12. **Payload 12 — Unbounded Tenant Enumeration (`Workspace` List Without Owner Filter)**:
    - Authenticated user `user_1` executes an unconstrained `list` query across `/workspaces` containing documents owned by `user_2`.
    - Expected: `PERMISSION_DENIED` (blocked by `existing().ownerId == request.auth.uid`).
