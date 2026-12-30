# nexvora V1 — Safe Backup & Disaster Recovery Runbook

## 1. Current Data Export & Backup Capabilities

### A. In-Application Workspace CSV Export (Implemented & Active)
- **Location**: `src/components/ErpModulesView.tsx` (`handleExportCsv`)
- **Behavior**: Exports the active tenant's filtered or complete ERP module records (`recordId`, `code`, `title`, `subtitle`, `status`, `amountMinor`, `amountRupees`, `referenceCode`, `dueDate`, `notes`, `updatedAt`) to a timestamped CSV file (`nexvora_<module>_<YYYY-MM-DD>.csv`) with RFC-4180 quote escaping.
- **Limitations**: Client-side CSV export covers tabular ERP records for operator reporting and offline ledger inspection, but is **not** a full database backup (it does not include `workspaces/{workspaceId}` metadata, `members`, `auditLogs`, `billing/subscription`, or nested `payload` JSON structures).

### B. GCP / Firebase Managed Firestore Backups (Recommended Production Architecture)
For database `ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce` in project `gen-lang-client-0897075558`:
1. **Point-in-Time Recovery (PITR)**:
   - Maintains continuous 7-day history at 1-minute granularity.
   - Enable via GCP CLI:
     ```bash
     gcloud firestore databases update \
       --database="ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce" \
       --enable-pitr \
       --project="gen-lang-client-0897075558"
     ```
2. **Scheduled Managed Exports to Cloud Storage (GCS)**:
   - Provision a dedicated, region-matched (`asia-southeast1`), uniform-access GCS bucket with Object Versioning and a 30-day retention policy:
     ```bash
     gcloud storage buckets create gs://yuktara-v1-firestore-backups-prod \
       --location=asia-southeast1 \
       --uniform-bucket-level-access \
       --project="gen-lang-client-0897075558"
     ```
   - Trigger an on-demand managed export before any schema or release cutover:
     ```bash
     gcloud firestore export gs://yuktara-v1-firestore-backups-prod/manual-$(date -u +%Y%m%dT%H%M%SZ) \
       --database="ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce" \
       --collection-ids=workspaces,users \
       --project="gen-lang-client-0897075558"
     ```
3. **Firestore Scheduled Daily/Weekly Backups**:
   - Configure native Firestore backup schedules:
     ```bash
     gcloud firestore backups schedules create \
       --database="ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce" \
       --recurrence=daily \
       --retention=14d \
       --project="gen-lang-client-0897075558"
     ```

---

## 2. Non-Destructive Restore Procedure (Side-by-Side Recovery)

**CRITICAL RULE**: Never run `gcloud firestore import` directly over the live production database `ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce`, as Firestore imports overwrite existing documents with matching IDs and can clobber newer journal entries, stock balances, or payment settlements.

### Step 1: Restore into an Isolated Staging/Recovery Database
Restore from a managed backup or PITR timestamp into a new isolated database instance (`nexvora-recovery-YYYYMMDD`):
```bash
gcloud firestore databases restore \
  --source-backup="projects/gen-lang-client-0897075558/locations/asia-southeast1/backups/<BACKUP_ID>" \
  --destination-database="nexvora-recovery-$(date -u +%Y%m%d)" \
  --project="gen-lang-client-0897075558"
```

### Step 2: Verify Accounting & Tenant Integrity in the Recovery Database
Before promoting or copying any tenant records back to production:
1. Verify double-entry accounting balance: sum of all `debitMinor` must equal sum of all `creditMinor` across all `journal_entry` records in `/workspaces/{workspaceId}/records`.
2. Verify stock ledger integrity: compare `inventory` `onHandQty` against cumulative movements (`purchase_order` GRNs, `pos_order` checkouts, `warehouse_transfer` postings, `production_order` completions/rollbacks).
3. Verify tenant boundary fields (`workspaceId` and `ownerId`) on every restored document.

### Step 3: Selective Tenant or Cutover Promotion
- **Single-Tenant Recovery**: Copy only the affected `/workspaces/{workspaceId}` subtree from `nexvora-recovery-YYYYMMDD` after placing that workspace in `readOnlyMode: true` during maintenance.
- **Full Disaster Cutover**: Update `firestoreDatabaseId` in configuration to point to the verified recovery database and deploy `firestore.rules` to that database prior to opening traffic.

---

## 3. Drill & Verification Status
- **Documented Runbook**: COMPLETE (`BACKUP_RESTORE_RUNBOOK.md`)
- **Destructive Live Restore Executed**: NO (intentionally avoided to protect live database `ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce`)
- **Live Restore Drill Status**: NOT TESTED (requires operator IAM execution of `gcloud firestore databases restore` into a separate recovery database outside the AI Studio container)
