# CareCore HMS — Local Hospital Management System (React + PHP + SQLite)

A lightweight, multi-PC local Hospital Management System that runs **without starting XAMPP, Apache, or MySQL**.

## How It Works Without XAMPP
1. **Database = SQLite (`backend/data/hospital.db`)**: No MySQL server needed. Data is stored in a single file with WAL mode enabled so multiple reception/doctor PCs can read and write concurrently.
2. **Backend + Frontend in One Server**: The React app is compiled into `frontend/dist/`. PHP's built-in web server (`php -S 0.0.0.0:8080`) serves both the React UI and the `/api/*` REST endpoints from a single process.
3. **Portable PHP Option**: If deploying to a fresh Windows PC that has never installed XAMPP, download the official **PHP 8.x Zip (x64 Thread Safe)** from `https://windows.php.net/download/`, extract it to `runtime\php\`, and enable `extension=pdo_sqlite` in `runtime\php\php.ini`. `start-hospital.bat` will automatically use `runtime\php\php.exe` first.

---

## Quick Start (Single Double-Click)
- Double-click **`start-hospital.bat`** (opens in browser at `http://localhost:8080`).
- **Auto-start silently on Windows boot** (no console window, zero manual steps for the client):
  Double-click **`install-autostart.bat`**.

### Default Demo Accounts
| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `admin123` |
| Doctor | `doctor` | `doctor123` |
| Receptionist | `reception` | `reception123` |

**Before going live:** sign in as Admin, create real staff accounts under **Users & Access**, then deactivate the demo accounts and change the admin password.

## Backups and Restore
Backups run automatically (daily by default) into `backend/data/backups/`. Admin manages them under **Backup & Recovery**. A restore is staged from the screen and applied the next time `start-hospital.bat` starts the server.

---

## Accessing From Multiple PCs via a Dedicated IP Address

### Step 1 & 2: Auto-Detect & Set Dedicated Static IP + Firewall (One-Click)
Double-click **`setup-network.bat`** (and click **Yes** when Windows asks for Administrator permission). It will automatically:
1. Open TCP port `8080` in Windows Firewall.
2. Detect your active Ethernet/Wi-Fi adapter, router gateway, and DNS.
3. Find an unused IP on your subnet (for example, `192.168.1.200`) and lock it in as your dedicated static IP (or keep your existing static IP if already configured).

*(Prefer manual control? You can still bind a specific IP via PowerShell as Administrator:)*
```powershell
.\setup-network.ps1 -InterfaceAlias "Ethernet" -StaticIP "192.168.1.50" -DefaultGateway "192.168.1.1" -DnsServer "8.8.8.8"
```

### Step 3: Open From Other PCs on the Network
On any reception desk, doctor room PC, or tablet connected to the same network, open Chrome/Edge and visit:
```text
http://<DEDICATED_IP>:8080
```
For example: `http://192.168.1.50:8080`

You can also view the active LAN URLs anytime inside the app under **Network & Staff**.

## What is new in v1.1
- **Administrator:** system dashboard, Security (policy, login history, sessions, unlock), Backup & Recovery, account lockout.
- **Approvals:** one page for the Hospital Administrator to decide discount, refund, stock-adjustment and access requests. Nobody can approve their own request.
- **Alerts:** each role sees only its own alerts (stock for pharmacy, critical results for clinicians, system health for the System Administrator).
- **Clinical:** nurses record allergies and see previous vitals; doctors see lab and imaging results inside the consultation and acknowledge critical results.
- **Billing:** printable patient payment statement.
- **Demo accounts:** the Hospital Administrator demo login is `director` / `director123`. Remove all demo accounts before real use.

## What is new in v1.3
- **Patient journey verified end to end:** register, visit, invoice, payment, triage, consultation, lab and imaging orders, results, prescription, dispensing, completion.
- **Charges follow orders:** lab, imaging and drug orders create an invoice automatically. Cash patients must pay (or the cashier authorises with a reason) before the service proceeds. Insured and emergency visits are exempt.
- **Payment safety:** payments cannot exceed the balance, and a visit is approved only when the invoice is fully paid or the cashier authorises it.
- **Duplicate merge:** reception requests, the Hospital Administrator approves under Approvals; history, bills and results move to the kept record, allergies are combined, the old MRN stays searchable.
- **Medicine substitution:** the pharmacist requests, the prescribing doctor approves, then dispensing uses the substitute.
- **Radiology:** new Schedule tab with appointments by day and a list of exams needing a slot.
- **Confirmations** before sign out, dispensing, verifying results, completing consultations, suspending accounts, approving visits and stock adjustments.
- **New look:** refreshed design system, segmented tabs, soft badges, animated dialogs and toasts.

## What is new in v1.4
- **Insurance claims** (Billing > Insurance Claims): visits for insured patients are bundled into a claim once the doctor records an ICD-10 code and the patient has a valid membership number. The cashier submits it and records the insurer's decision (approved amount or rejection reason, with resubmission). The accountant records insurer payments, which settle the invoices.
- **Orders raised before charging existed** now get invoices automatically on first start, so nothing is dispensed unbilled.
- **Registration stepper bug fixed:** clicking Next on the Insurance step no longer saves the patient early.
- **Visit approval:** only a cashier or the Hospital Administrator can approve a visit; the API ignores any approval status sent when a visit is created; new visits take the patient's payment category by default.
- The whole journey (register, visit, invoice, payment, triage, consultation, lab, imaging, prescription, dispensing) was also driven through the real screens in a browser.

## What is new in v2.0
- **Sessions:** a slow request from an old sign-in can no longer end a new one (the "session expired right after login" problem on a second computer). One shared background check replaces many, and a network blip no longer signs anyone out.
- **Doctor workspace:** opens as a slide-over panel with four tabs (Clinical notes, Orders & results, Prescription, Visit messages). Each lab and imaging order shows its stage and lets the doctor accept, accept and close the visit, request a repeat, remind the department, add the finding to the plan, prescribe, order a follow-up, message the department or cancel an order that has not started.
- **Results to Review** tab in the doctor's queue so nothing waits unseen.
- **Prescription list:** add several medicines, send once. They stay one prescription with one total, even if the doctor adds more after payment. Medicines can be removed before dispensing.
- **Lab and radiology:** work forms open in a slide-over panel, show the doctor's feedback, have a message thread, and statuses read plainly (Sent to doctor, Reviewed by doctor, Doctor asked for a repeat). Only a doctor can accept a result or send it back; an amended result goes back to the doctor for review.
- **Messages** between departments on lab orders, imaging orders, prescriptions and visits.
- **Delete unused data (audited):** unused patients (Hospital Admin), untouched visits (Reception, Hospital Admin), unpaid unlinked invoices (Cashier, Hospital Admin), unused services (Hospital Admin), never-used accounts (System Admin), uncollected lab/imaging orders and unpaid prescriptions (ordering doctor).
- **Grouped actions:** each row has one main button plus an Actions menu sorted into groups; dangerous actions sit last under "Danger zone".
- Dialogs always open above the navbar and scroll when tall.

Keep your existing `backend/data` folder when you copy this version over yours; the database updates itself on first start.

## What is new in v2.1
- **Database no longer locks up:** the system now waits for a busy moment instead of failing ("database is locked" was showing in Technical Errors and could break sign-in). Many background checks were also reduced.
- **Messages alert the right people:** replies on lab orders, imaging orders, prescriptions and visits appear in the Alerts list, and tapping an alert opens the right screen.
- **My Account:** shows where you are signed in, with a button to sign out other computers. Administrators can end any session under Security.
- **Department dashboards:** lab, radiology and pharmacy staff see their work counts and the next items to pick up.
- **Screen fixes found in a full visual review of every screen for every role:** correct radiology and nursing icons, centred confirmation dialogs, labelled prescription fields, a medicine list and total in the dispense window, plain wording for unverified results, tidier action buttons, a shorter admin menu, Escape closes pop-ups, and a cleaner phone layout.

## What is new in v2.2
- Billing rows no longer carry a hidden duplicate set of buttons; all actions are in the main button and the grouped Actions menu.
- The Alerts panel closes when you click elsewhere or press Escape.
- Re-tested end to end: full patient journey through the real screens for every role, with a visual walkthrough.

## What is new in v3.0
- **Phone layout redesigned:** compact top bar (menu, title, SOS, alerts), a bottom tab bar for the main screens with a More button, tables shown as cards, scrolling tabs, full-screen side panels with pinned buttons, bottom-sheet pop-ups, 16-pixel inputs and larger touch targets.
- **Emergency access now does real work:**
  - A red bar shows the minutes left, with an End now button.
  - Nurses and doctors get a panel of unpaid patients with Treat now: the visit becomes an Emergency visit and lab, imaging and pharmacy can proceed; the charges stay open for the cashier.
  - Lab, radiology and pharmacy staff can use it to read a patient's full clinical history.
  - The reason is saved in the audit trail and shown as an alert to the Hospital Administrator and the Auditor.
