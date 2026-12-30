# nexvora V1 — Business Health Center Specification

## 1. Overview & Purpose

The **Business Health Center** provides real-time operational vitals, deterministic risk scoring, and a prioritized action dispatch center for the currently authenticated tenant's active workspace. It operates strictly within the zero-trust security boundaries of Nexvora V1, ensuring zero mock data, zero cross-tenant contamination, and immediate real-time responsiveness.

---

## 2. Navigation & User Access

1. **Main Desktop Sidebar & Mobile Navigation**:
   - Section ID: `'business_health'`
   - Group: `Overview & Intelligence`
   - Label: `Business Health Center`
   - Icon: `HeartPulse` / `Activity`
2. **Global Command Palette (`Cmd+K` / `Ctrl+K`)**:
   - Registered under `Navigation` group:
     - Title: `Business Health Center`
     - Subtitle: `Live operational vitals · Prioritized risk mitigation · Workspace health index`
     - 1-click execution jumps directly to `/business_health` view.
3. **Executive Dashboard Integration**:
   - Header action button in `DashboardView`: "Health Center" with direct navigation.
   - Quick module jump cards link to `business_health`.

---

## 3. Data Sources & Strict Tenant Isolation

Every metric displayed is derived exclusively from authorized operational subcollection records:
- **Firestore Path**: `/workspaces/{workspaceId}/records/{recordId}`
- **Security Rule Enforcement**:
  - Requires `request.auth != null && request.auth.token.email_verified == true`.
  - Master gate verifies user membership in `workspaces/{workspaceId}/members/{request.auth.uid}` or workspace ownership (`resource.data.ownerId == request.auth.uid`).
  - Strict tenant boundary: queries enforce `where('workspaceId', '==', activeWorkspace.workspaceId)`.
- **Zero Mock / Synthetic Fallbacks**:
  - When an active workspace has zero records in a given module, the system explicitly displays `0` and flags `(No records in workspace yet)`, rather than injecting fake sample numbers.
  - New/empty workspaces transition into an explicit `"Awaiting Workspace Data"` baseline state without throwing runtime errors or division-by-zero crashes.

---

## 4. Key Operational Vital Signs

| Metric | Source Module | Conditions | Display Output |
| :--- | :--- | :--- | :--- |
| **Total Customers** | `customer` | `module === 'customer'` | Total count + active account breakdown |
| **Open Quotations** | `quotation` | Status not in `['accepted', 'converted', 'rejected', 'cancelled', 'expired', 'closed']` | Active proposal count + aggregate pipeline INR value |
| **Unpaid Invoices** | `invoice` | Status not in `['paid', 'cancelled', 'void']` and `balance > 0` | Unpaid invoice count + total outstanding receivables |
| **Overdue Invoices** | `invoice` | `status === 'Overdue'` or `dateIso < today` with `balance > 0` | Overdue count + high-risk receivable balance |
| **Low-Stock SKUs** | `product` | `quantity <= (minThreshold > 0 ? minThreshold : 5)` | Low stock count + breakout of zero-stock depleted items |
| **Pending Tasks** | `task` | Status not in `['completed', 'done', 'cancelled']` | Total pending count + urgent/overdue task breakout |
| **Delayed Projects**| `project` | Status not in `['completed', 'done', 'cancelled']` and `dateIso < today` | Delayed project count with scheduled deadline targets |

---

## 5. Prioritized Action Center Algorithm

Action items are generated deterministically and prioritized based on financial exposure and operational severity:

| Priority | Severity Weight | Condition | Default Target Section | Direct Action Label |
| :--- | :--- | :--- | :--- | :--- |
| **Critical** | `98` | Overdue invoice with balance $\ge$ ₹30,000 or status `Overdue` | `invoicing` | Settle Invoice |
| **Critical** | `96` | Out-of-stock product (`quantity == 0`) | `inventory` | Restock Inventory |
| **Critical** | `95` | Urgent/Critical task past scheduled milestone date | `hr_projects` | Complete Task |
| **High** | `88` | Overdue invoice with balance < ₹30,000 | `invoicing` | Settle Invoice |
| **High** | `85` | Low-stock product (`0 < quantity <= minThreshold`) | `inventory` | Restock Inventory |
| **High** | `84` | Project milestone past target deadline date | `hr_projects` | Review Project |
| **High** | `82` | Standard task past milestone deadline | `hr_projects` | Complete Task |
| **Medium** | `65` | Open quotation awaiting prospect conversion | `sales_pos` | Convert Quotation |

### Deterministic Sorting Order:
1. `severityWeight` descending (Critical $\rightarrow$ High $\rightarrow$ Medium $\rightarrow$ Low).
2. For equal severity, monetary balance or inventory quantity descending.
3. Lexicographic code sorting (`a.code.localeCompare(b.code)`).

---

## 6. Business Health Index Scoring Model

The Business Health Index provides a deterministic score from $0$ to $100$:

$$\text{Health Score} = 100 - \sum \text{Deductions}$$

| Operational Hazard | Deduction Rate | Deduction Cap |
| :--- | :--- | :--- |
| **Overdue Invoice** | -15 points each | Capped at -30 points |
| **Out-of-Stock SKU (0 qty)** | -10 points each | Capped at -20 points |
| **Low-Stock SKU ($0 < q \le \text{min}$)** | -5 points each | Capped at -15 points |
| **Overdue Operational Task** | -5 points each | Capped at -15 points |
| **Delayed Project** | -10 points each | Capped at -20 points |

### Rating Tiers:
- **$90 - 100\%$**: Optimal (Emerald)
- **$75 - 89\%$**: Good (Emerald)
- **$50 - 74\%$**: Attention Needed (Amber)
- **$0 - 49\%$**: Critical Risk (Rose)
- **Empty Workspace**: $100\%$ Awaiting Workspace Data (Uninitialized state)

---

## 7. Real-Time Reactivity & Multi-Tenant Isolation

1. **Reactive Firestore Listener**:
   Backed by `onSnapshot(query(collection(db, 'workspaces', wsId, 'records'), where('workspaceId', '==', wsId)))`. Any operational write (invoicing, stock deduct, task update) triggers immediate automatic re-calculation.
2. **Explicit Refresh Button**:
   Provides immediate manual refresh with visual spin feedback and toast notification confirming live Firestore sync status.
3. **Multi-Tenant Filter Function (`filterRecordsByWorkspace`)**:
   Guarantees that records from foreign workspaces are dropped before computing vitals, scores, or action lists.
4. **Read-Only Subscription Enforcement**:
   When a workspace trial expires or subscription is past due, the Health Center continues to monitor real records in safe read-only mode, disabling write mutations while maintaining complete visibility.

---

## 8. Verification & Test Coverage

Automated tests in `business-health.test.ts` and `erp-regression.test.ts` (Suite 14) enforce:
1. Metric calculations across all six operational domains.
2. Zero cross-tenant metric contamination under multi-tenant data sets.
3. Graceful handling of empty/uninitialized workspaces.
4. Deterministic action priority ordering (Critical before High before Medium).
5. Mathematical accuracy of the Business Health Index and score deduction boundaries.
