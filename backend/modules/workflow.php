<?php
declare(strict_types=1);

function ensure_workflow_tables(PDO $pdo): void
{
    add_column_if_missing($pdo, 'lab_requests', 'invoice_id', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'lab_requests', 'doctor_review_status', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'lab_requests', 'doctor_review_notes', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'lab_requests', 'doctor_reviewed_by', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'lab_requests', 'doctor_reviewed_at', 'TEXT DEFAULT NULL');
    add_column_if_missing($pdo, 'lab_requests', 'is_urgent_ping', 'INTEGER NOT NULL DEFAULT 0');
    add_column_if_missing($pdo, 'lab_requests', 'reminder_note', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'lab_requests', 'reminded_at', 'TEXT DEFAULT NULL');
    add_column_if_missing($pdo, 'imaging_requests', 'invoice_id', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'imaging_requests', 'doctor_review_status', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'imaging_requests', 'doctor_review_notes', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'imaging_requests', 'doctor_reviewed_by', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'imaging_requests', 'doctor_reviewed_at', 'TEXT DEFAULT NULL');
    add_column_if_missing($pdo, 'imaging_requests', 'is_urgent_ping', 'INTEGER NOT NULL DEFAULT 0');
    add_column_if_missing($pdo, 'imaging_requests', 'reminder_note', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'imaging_requests', 'reminded_at', 'TEXT DEFAULT NULL');
    add_column_if_missing($pdo, 'prescriptions', 'invoice_id', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'invoices', 'service_authorized', 'INTEGER NOT NULL DEFAULT 0');
    add_column_if_missing($pdo, 'invoices', 'authorized_by', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'invoices', 'authorized_reason', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'patients', 'merged_into', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'prescription_items', 'original_drug_name', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'prescription_items', 'sub_drug_id', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'prescription_items', 'sub_status', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'prescription_items', 'sub_reason', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'prescription_items', 'sub_requested_by', 'INTEGER DEFAULT NULL');
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS order_comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ref_type TEXT NOT NULL,
            ref_id INTEGER NOT NULL,
            author_id INTEGER NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_order_comments_ref ON order_comments (ref_type, ref_id);
        CREATE TABLE IF NOT EXISTS thread_reads (
            user_id INTEGER NOT NULL,
            ref_type TEXT NOT NULL,
            ref_id INTEGER NOT NULL,
            last_id INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (user_id, ref_type, ref_id)
        );
        CREATE TABLE IF NOT EXISTS patient_merge_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            primary_id INTEGER NOT NULL,
            duplicate_id INTEGER NOT NULL,
            reason TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Pending',
            requested_by INTEGER DEFAULT NULL,
            approved_by INTEGER DEFAULT NULL,
            decision_notes TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            decided_at TEXT DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS mrn_aliases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            old_mrn TEXT NOT NULL,
            merged_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
    ");
}

/** Creates an unpaid invoice for an order (lab, imaging, drugs). Returns invoice id or null when nothing is chargeable. */
function create_charge_invoice(PDO $pdo, array $user, array $enc, array $items): ?int
{
    $subtotal = 0.0;
    foreach ($items as $it) $subtotal += max(1, (int)$it['qty']) * (float)$it['unit_price'];
    if ($subtotal <= 0) return null;
    $invNo = next_ref($pdo, 'INV', 'invoices');
    $pdo->prepare('INSERT INTO invoices (invoice_no, patient_id, encounter_id, payment_category, subtotal, discount, total_amount, paid_amount, balance, status, created_by) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)')
        ->execute([$invNo, $enc['patient_id'], $enc['id'], $enc['payment_category'] ?: 'Cash', $subtotal, $subtotal, $subtotal, 'Unpaid', $user['uid']]);
    $invId = (int)$pdo->lastInsertId();
    $st = $pdo->prepare('INSERT INTO invoice_items (invoice_id, service_id, description, qty, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?)');
    foreach ($items as $it) {
        $qty = max(1, (int)$it['qty']);
        $st->execute([$invId, $it['service_id'] ?? null, $it['description'], $qty, (float)$it['unit_price'], $qty * (float)$it['unit_price']]);
    }
    log_audit($pdo, $user, 'INVOICE_AUTO_CREATED', 'invoices', (string)$invId, "$invNo created from clinical order, total $subtotal");
    return $invId;
}

function service_charge(PDO $pdo, int $serviceId, string $fallbackName): array
{
    $row = $serviceId > 0 ? $pdo->query("SELECT name, price FROM services WHERE id = $serviceId")->fetch() : false;
    return ['service_id' => $serviceId ?: null, 'description' => $row ? $row['name'] : $fallbackName, 'qty' => 1, 'unit_price' => $row ? (float)$row['price'] : 0.0];
}

/** Deletes an unpaid invoice with zero payments when its underlying unused order is cancelled. */
function cancel_unused_invoice(PDO $pdo, ?int $invoiceId, array $user, string $reason): void
{
    if (!$invoiceId) return;
    $inv = $pdo->query("SELECT id, invoice_no, paid_amount, status FROM invoices WHERE id = $invoiceId")->fetch();
    if (!$inv) return;
    if ((float)$inv['paid_amount'] > 0.01) {
        json_response(['error' => "Cannot delete: invoice {$inv['invoice_no']} already has recorded payments."], 409);
    }
    $pdo->prepare('DELETE FROM invoice_items WHERE invoice_id = ?')->execute([$invoiceId]);
    $pdo->prepare('DELETE FROM invoices WHERE id = ?')->execute([$invoiceId]);
    log_audit($pdo, $user, 'INVOICE_CANCELLED', 'invoices', (string)$invoiceId, "{$inv['invoice_no']}: $reason");
}

/** Stops a service being delivered before it is paid, unless the visit is exempt or an authorisation was recorded. */
function require_charge_cleared(PDO $pdo, ?int $invoiceId, int $encounterId): void
{
    if (!$invoiceId) return;
    $inv = $pdo->query("SELECT invoice_no, balance, service_authorized FROM invoices WHERE id = $invoiceId")->fetch();
    if (!$inv || (float)$inv['balance'] <= 0.01 || (int)$inv['service_authorized'] === 1) return;
    $enc = $pdo->query("SELECT payment_category, visit_type FROM encounters WHERE id = $encounterId")->fetch();
    if ($enc && (($enc['payment_category'] ?? 'Cash') !== 'Cash' || ($enc['visit_type'] ?? '') === 'Emergency')) return;
    json_response(['error' => "Payment required first: invoice {$inv['invoice_no']} has an unpaid balance of " . number_format((float)$inv['balance']) . '. The cashier can record payment or authorise the service.'], 402);
}

function handle_merge_requests(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'patients.request_merge', 'patients.approve_merge', 'audit.view');
        json_response($pdo->query("
            SELECT m.*, pp.mrn AS primary_mrn, pp.full_name AS primary_name, dp.mrn AS duplicate_mrn, dp.full_name AS duplicate_name,
                   req.full_name AS requested_by_name, app.full_name AS approved_by_name
            FROM patient_merge_requests m
            JOIN patients pp ON pp.id = m.primary_id
            JOIN patients dp ON dp.id = m.duplicate_id
            LEFT JOIN users req ON req.id = m.requested_by
            LEFT JOIN users app ON app.id = m.approved_by
            ORDER BY m.id DESC LIMIT 100
        ")->fetchAll());
    }
    $body = read_json_body();
    if ($method === 'POST') {
        require_perm($user, 'patients.request_merge');
        $primary = (int)($body['primary_id'] ?? 0);
        $dup = (int)($body['duplicate_id'] ?? 0);
        $reason = trim((string)($body['reason'] ?? ''));
        if ($primary <= 0 || $dup <= 0 || $primary === $dup || strlen($reason) < 5) {
            json_response(['error' => 'Choose two different patient records and give a reason.'], 400);
        }
        $cnt = (int)$pdo->query("SELECT COUNT(*) FROM patients WHERE id IN ($primary, $dup) AND merged_into IS NULL")->fetchColumn();
        if ($cnt !== 2) json_response(['error' => 'Both records must exist and not already be merged.'], 400);
        $open = (int)$pdo->query("SELECT COUNT(*) FROM patient_merge_requests WHERE status = 'Pending' AND (duplicate_id IN ($primary, $dup) OR primary_id IN ($primary, $dup))")->fetchColumn();
        if ($open > 0) json_response(['error' => 'A merge request for one of these records is already pending.'], 409);
        $pdo->prepare('INSERT INTO patient_merge_requests (primary_id, duplicate_id, reason, requested_by) VALUES (?, ?, ?, ?)')->execute([$primary, $dup, $reason, $user['uid']]);
        $newId = (int)$pdo->lastInsertId();
        log_audit($pdo, $user, 'MERGE_REQUESTED', 'patient_merge_requests', (string)$newId, "Merge #$dup into #$primary: $reason");
        bump_sync_rev($pdo);
        json_response(['id' => $newId, 'status' => 'Pending'], 201);
    }
    if ($method === 'PATCH' && $id !== null) {
        require_perm($user, 'patients.approve_merge');
        $req = $pdo->query("SELECT * FROM patient_merge_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Merge request not found.'], 404);
        if ($req['status'] !== 'Pending') json_response(['error' => 'Request already decided.'], 400);
        if ((int)$req['requested_by'] === (int)$user['uid']) json_response(['error' => 'You cannot approve your own request.'], 403);
        $decision = trim((string)($body['status'] ?? 'Approved'));
        if (!in_array($decision, ['Approved', 'Rejected'], true)) json_response(['error' => 'Decision must be Approved or Rejected.'], 400);
        $pdo->beginTransaction();
        try {
            if ($decision === 'Approved') {
                $p = (int)$req['primary_id'];
                $d = (int)$req['duplicate_id'];
                $tables = $pdo->query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_COLUMN);
                foreach ($tables as $t) {
                    if (in_array($t, ['patients', 'patient_merge_requests', 'mrn_aliases'], true)) continue;
                    $cols = array_column($pdo->query("PRAGMA table_info(\"$t\")")->fetchAll(), 'name');
                    if (in_array('patient_id', $cols, true)) $pdo->exec("UPDATE \"$t\" SET patient_id = $p WHERE patient_id = $d");
                }
                $dup = $pdo->query("SELECT mrn, allergies FROM patients WHERE id = $d")->fetch();
                $pri = $pdo->query("SELECT allergies FROM patients WHERE id = $p")->fetch();
                $allergies = trim(implode(', ', array_filter(array_unique([trim((string)$pri['allergies']), trim((string)$dup['allergies'])]), fn($x) => $x !== '' && strtolower($x) !== 'none')));
                $pdo->prepare('UPDATE patients SET allergies = ? WHERE id = ?')->execute([$allergies ?: 'None', $p]);
                $pdo->prepare("UPDATE patients SET merged_into = ?, status = 'Merged' WHERE id = ?")->execute([$p, $d]);
                $pdo->prepare('INSERT INTO mrn_aliases (patient_id, old_mrn) VALUES (?, ?)')->execute([$p, $dup['mrn']]);
            }
            $pdo->prepare('UPDATE patient_merge_requests SET status = ?, approved_by = ?, decision_notes = ?, decided_at = ? WHERE id = ?')
                ->execute([$decision, $user['uid'], trim((string)($body['decision_notes'] ?? '')), date('Y-m-d H:i:s'), $id]);
            log_audit($pdo, $user, 'MERGE_' . strtoupper($decision), 'patient_merge_requests', (string)$id, "Merge #{$req['duplicate_id']} into #{$req['primary_id']}");
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_response(['error' => 'Merge failed: ' . $e->getMessage()], 500);
        }
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'status' => $decision]);
    }
    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_substitutions(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'pharmacy.dispense', 'consultation.write');
        json_response($pdo->query("
            SELECT it.id, it.drug_name, it.original_drug_name, it.dosage, it.qty_prescribed, it.sub_status, it.sub_reason, it.sub_drug_id,
                   sd.name AS sub_drug_name, pr.rx_no, p.mrn, p.full_name AS patient_name, u.full_name AS requested_by_name
            FROM prescription_items it
            JOIN prescriptions pr ON pr.id = it.prescription_id
            JOIN patients p ON p.id = pr.patient_id
            LEFT JOIN drugs sd ON sd.id = it.sub_drug_id
            LEFT JOIN users u ON u.id = it.sub_requested_by
            WHERE it.sub_status != ''
            ORDER BY it.id DESC LIMIT 100
        ")->fetchAll());
    }
    $body = read_json_body();
    if ($method === 'POST') {
        require_perm($user, 'pharmacy.dispense');
        $itemId = (int)($body['item_id'] ?? 0);
        $subDrug = (int)($body['substitute_drug_id'] ?? 0);
        $reason = trim((string)($body['reason'] ?? ''));
        $item = $pdo->query("SELECT it.*, pr.status AS rx_status FROM prescription_items it JOIN prescriptions pr ON pr.id = it.prescription_id WHERE it.id = $itemId")->fetch();
        if (!$item || $subDrug <= 0 || strlen($reason) < 5) json_response(['error' => 'Choose a prescription item, a substitute medicine and a reason.'], 400);
        if (in_array($item['rx_status'], ['Dispensed', 'Fully dispensed'], true)) json_response(['error' => 'This prescription is already dispensed.'], 400);
        if ($subDrug === (int)$item['drug_id']) json_response(['error' => 'The substitute must be a different medicine.'], 400);
        if (!$pdo->query("SELECT id FROM drugs WHERE id = $subDrug AND is_active = 1")->fetch()) json_response(['error' => 'Substitute medicine not found.'], 404);
        $pdo->prepare("UPDATE prescription_items SET sub_drug_id = ?, sub_status = 'Pending', sub_reason = ?, sub_requested_by = ? WHERE id = ?")->execute([$subDrug, $reason, $user['uid'], $itemId]);
        log_audit($pdo, $user, 'SUBSTITUTION_REQUESTED', 'prescription_items', (string)$itemId, $reason);
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'status' => 'Pending'], 201);
    }
    if ($method === 'PATCH' && $id !== null) {
        require_perm($user, 'consultation.write');
        $item = $pdo->query("SELECT * FROM prescription_items WHERE id = $id")->fetch();
        if (!$item || $item['sub_status'] !== 'Pending') json_response(['error' => 'No pending substitution for this item.'], 404);
        $decision = trim((string)($body['status'] ?? 'Approved'));
        if (!in_array($decision, ['Approved', 'Rejected'], true)) json_response(['error' => 'Decision must be Approved or Rejected.'], 400);
        if ($decision === 'Approved') {
            $sub = $pdo->query("SELECT id, name FROM drugs WHERE id = " . (int)$item['sub_drug_id'])->fetch();
            $pdo->prepare("UPDATE prescription_items SET original_drug_name = drug_name, drug_id = ?, drug_name = ?, sub_status = 'Approved' WHERE id = ?")->execute([$sub['id'], $sub['name'], $id]);
        } else {
            $pdo->prepare("UPDATE prescription_items SET sub_status = 'Rejected' WHERE id = ?")->execute([$id]);
        }
        log_audit($pdo, $user, 'SUBSTITUTION_' . strtoupper($decision), 'prescription_items', (string)$id, 'Decided by prescriber');
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'status' => $decision]);
    }
    json_response(['error' => 'Method not allowed.'], 405);
}

function ensure_claims_tables(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS claims (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            claim_no TEXT NOT NULL UNIQUE,
            patient_id INTEGER NOT NULL,
            encounter_id INTEGER NOT NULL,
            insurer TEXT NOT NULL DEFAULT '',
            member_no TEXT NOT NULL DEFAULT '',
            icd10_code TEXT NOT NULL DEFAULT '',
            total_amount REAL NOT NULL DEFAULT 0,
            approved_amount REAL NOT NULL DEFAULT 0,
            paid_amount REAL NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'Draft',
            rejection_reason TEXT DEFAULT '',
            created_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            submitted_at TEXT DEFAULT NULL,
            decided_at TEXT DEFAULT NULL,
            paid_at TEXT DEFAULT NULL
        );
    ");
    add_column_if_missing($pdo, 'invoices', 'claim_id', 'INTEGER DEFAULT NULL');
}

/** One-time: attach charges to orders raised before charging existed, so nothing is dispensed unbilled. */
function backfill_charges(PDO $pdo): void
{
    if (system_setting($pdo, 'charges_backfilled', '0') === '1') return;
    $admin = $pdo->query("SELECT id AS uid, username, full_name, role FROM users WHERE role = 'system_admin' ORDER BY id LIMIT 1")->fetch();
    if ($admin) {
        $sets = [
            ['lab_requests', "status NOT IN ('Verified', 'Cancelled', 'Rejected')", 'test_name'],
            ['imaging_requests', "status NOT IN ('Verified', 'Cancelled')", 'exam_name'],
        ];
        foreach ($sets as [$table, $where, $nameCol]) {
            $rows = $pdo->query("SELECT t.id, t.encounter_id, t.service_id, t.$nameCol AS nm FROM $table t WHERE t.invoice_id IS NULL AND $where")->fetchAll();
            foreach ($rows as $r) {
                $enc = $pdo->query('SELECT * FROM encounters WHERE id = ' . (int)$r['encounter_id'])->fetch();
                if (!$enc) continue;
                $invId = create_charge_invoice($pdo, $admin, $enc, [service_charge($pdo, (int)$r['service_id'], (string)$r['nm'])]);
                if ($invId) $pdo->prepare("UPDATE $table SET invoice_id = ? WHERE id = ?")->execute([$invId, $r['id']]);
            }
        }
        $rxs = $pdo->query("SELECT id, encounter_id FROM prescriptions WHERE invoice_id IS NULL AND status NOT IN ('Dispensed', 'Fully dispensed', 'Cancelled')")->fetchAll();
        foreach ($rxs as $rx) {
            $enc = $pdo->query('SELECT * FROM encounters WHERE id = ' . (int)$rx['encounter_id'])->fetch();
            if (!$enc) continue;
            $charge = [];
            foreach ($pdo->query('SELECT it.drug_name, it.qty_prescribed, d.unit_price FROM prescription_items it LEFT JOIN drugs d ON d.id = it.drug_id WHERE it.prescription_id = ' . (int)$rx['id'])->fetchAll() as $it) {
                $charge[] = ['service_id' => null, 'description' => $it['drug_name'], 'qty' => max(1, (int)$it['qty_prescribed']), 'unit_price' => (float)$it['unit_price']];
            }
            $invId = create_charge_invoice($pdo, $admin, $enc, $charge);
            if ($invId) $pdo->prepare('UPDATE prescriptions SET invoice_id = ? WHERE id = ?')->execute([$invId, $rx['id']]);
        }
    }
    $pdo->prepare('INSERT INTO system_settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')->execute(['charges_backfilled', '1']);
}

function handle_claims(PDO $pdo, string $method, ?int $id, array $user): never
{
    $canWork = has_perm($user, 'billing.claims');
    $canPay = has_perm($user, 'billing.claims_pay');
    if (!$canWork && !$canPay && !has_perm($user, 'billing.approve_adjustment') && !has_perm($user, 'audit.findings')) {
        json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
    }

    if ($method === 'GET') {
        $claims = $pdo->query("
            SELECT c.*, p.mrn, p.full_name AS patient_name, e.visit_no, u.full_name AS created_by_name
            FROM claims c JOIN patients p ON p.id = c.patient_id JOIN encounters e ON e.id = c.encounter_id
            LEFT JOIN users u ON u.id = c.created_by ORDER BY c.id DESC LIMIT 200
        ")->fetchAll();
        $ready = $pdo->query("
            SELECT e.id AS encounter_id, e.visit_no, e.payment_category AS insurer, p.id AS patient_id, p.mrn, p.full_name AS patient_name,
                   p.insurance_number AS member_no, p.insurance_expiry,
                   (SELECT COALESCE(SUM(total_amount), 0) FROM invoices i WHERE i.encounter_id = e.id AND i.claim_id IS NULL) AS total_amount,
                   (SELECT icd10_code FROM consultations c WHERE c.encounter_id = e.id ORDER BY c.id DESC LIMIT 1) AS icd10_code
            FROM encounters e JOIN patients p ON p.id = e.patient_id
            WHERE e.payment_category != 'Cash'
              AND EXISTS (SELECT 1 FROM invoices i WHERE i.encounter_id = e.id AND i.claim_id IS NULL AND i.total_amount > 0)
            ORDER BY e.id DESC LIMIT 100
        ")->fetchAll();
        json_response(['claims' => $claims, 'ready' => $ready]);
    }

    $body = read_json_body();

    if ($method === 'POST') {
        if (!$canWork) json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
        $encId = (int)($body['encounter_id'] ?? 0);
        $row = $pdo->query("SELECT e.id, e.patient_id, e.payment_category, p.insurance_number, p.insurance_expiry, (SELECT icd10_code FROM consultations c WHERE c.encounter_id = e.id ORDER BY c.id DESC LIMIT 1) AS icd FROM encounters e JOIN patients p ON p.id = e.patient_id WHERE e.id = $encId")->fetch();
        if (!$row) json_response(['error' => 'Visit not found.'], 404);
        if ($row['payment_category'] === 'Cash') json_response(['error' => 'Cash visits are not claimed from an insurer.'], 400);
        if (trim((string)$row['insurance_number']) === '') json_response(['error' => 'The patient has no insurance membership number. Update the patient record first.'], 400);
        if (trim((string)$row['insurance_expiry']) !== '' && $row['insurance_expiry'] < date('Y-m-d')) json_response(['error' => 'The insurance membership has expired.'], 400);
        if (trim((string)$row['icd']) === '') json_response(['error' => 'The doctor has not recorded a diagnosis code (ICD-10) for this visit.'], 400);
        $total = (float)$pdo->query("SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE encounter_id = $encId AND claim_id IS NULL")->fetchColumn();
        if ($total <= 0) json_response(['error' => 'There is nothing to claim for this visit.'], 400);
        $no = next_ref($pdo, 'CLM', 'claims');
        $pdo->prepare('INSERT INTO claims (claim_no, patient_id, encounter_id, insurer, member_no, icd10_code, total_amount, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$no, $row['patient_id'], $encId, $row['payment_category'], $row['insurance_number'], $row['icd'], $total, $user['uid']]);
        $cid = (int)$pdo->lastInsertId();
        $pdo->exec("UPDATE invoices SET claim_id = $cid WHERE encounter_id = $encId AND claim_id IS NULL");
        log_audit($pdo, $user, 'CLAIM_CREATED', 'claims', (string)$cid, "$no for visit $encId, total $total");
        bump_sync_rev($pdo);
        json_response(['id' => $cid, 'claim_no' => $no], 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        $c = $pdo->query("SELECT * FROM claims WHERE id = $id")->fetch();
        if (!$c) json_response(['error' => 'Claim not found.'], 404);
        $action = trim((string)($body['action'] ?? ''));
        $now = date('Y-m-d H:i:s');
        if ($action === 'submit') {
            if (!$canWork) json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
            if (!in_array($c['status'], ['Draft', 'Rejected'], true)) json_response(['error' => 'Only draft or rejected claims can be submitted.'], 400);
            $pdo->prepare("UPDATE claims SET status = 'Submitted', submitted_at = ?, rejection_reason = '' WHERE id = ?")->execute([$now, $id]);
        } elseif ($action === 'approve') {
            if (!$canWork) json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
            if ($c['status'] !== 'Submitted') json_response(['error' => 'The claim has not been submitted.'], 400);
            $amt = (float)($body['approved_amount'] ?? 0);
            if ($amt <= 0 || $amt > (float)$c['total_amount'] + 0.01) json_response(['error' => 'Approved amount must be above zero and not more than the claim total.'], 400);
            $pdo->prepare("UPDATE claims SET status = 'Approved', approved_amount = ?, decided_at = ? WHERE id = ?")->execute([$amt, $now, $id]);
        } elseif ($action === 'reject') {
            if (!$canWork) json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
            if ($c['status'] !== 'Submitted') json_response(['error' => 'The claim has not been submitted.'], 400);
            $why = trim((string)($body['reason'] ?? ''));
            if (strlen($why) < 5) json_response(['error' => 'Record the insurer\'s rejection reason.'], 400);
            $pdo->prepare("UPDATE claims SET status = 'Rejected', rejection_reason = ?, decided_at = ? WHERE id = ?")->execute([$why, $now, $id]);
        } elseif ($action === 'payment') {
            if (!$canPay) json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
            if (!in_array($c['status'], ['Approved', 'Part-paid'], true)) json_response(['error' => 'Only approved claims can receive an insurer payment.'], 400);
            $amt = (float)($body['amount'] ?? 0);
            $left = (float)$c['approved_amount'] - (float)$c['paid_amount'];
            if ($amt <= 0 || $amt > $left + 0.01) json_response(['error' => 'Payment must be above zero and not more than ' . number_format($left) . '.'], 400);
            $ref = trim((string)($body['reference'] ?? ''));
            $remaining = $amt;
            $pdo->beginTransaction();
            try {
                foreach ($pdo->query("SELECT * FROM invoices WHERE claim_id = $id AND balance > 0.01 ORDER BY id")->fetchAll() as $inv) {
                    if ($remaining <= 0.001) break;
                    $part = min($remaining, (float)$inv['balance']);
                    $rcp = next_ref($pdo, 'RCP', 'payments');
                    $pdo->prepare('INSERT INTO payments (receipt_no, invoice_id, patient_id, amount, payment_method, tx_type, notes, received_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                        ->execute([$rcp, $inv['id'], $inv['patient_id'], $part, 'Insurance', 'Payment', "{$c['claim_no']} {$ref}", $user['uid']]);
                    $paid = (float)$inv['paid_amount'] + $part;
                    $bal = max(0.0, (float)$inv['total_amount'] - $paid);
                    $pdo->prepare('UPDATE invoices SET paid_amount = ?, balance = ?, status = ? WHERE id = ?')->execute([$paid, $bal, $bal <= 0.01 ? 'Paid' : 'Partial', $inv['id']]);
                    $remaining -= $part;
                }
                $newPaid = (float)$c['paid_amount'] + $amt;
                $pdo->prepare('UPDATE claims SET paid_amount = ?, status = ?, paid_at = ? WHERE id = ?')->execute([$newPaid, $newPaid >= (float)$c['approved_amount'] - 0.01 ? 'Paid' : 'Part-paid', $now, $id]);
                $pdo->commit();
            } catch (Throwable $e) {
                $pdo->rollBack();
                json_response(['error' => 'Payment failed: ' . $e->getMessage()], 500);
            }
        } else {
            json_response(['error' => 'Unknown claim action.'], 400);
        }
        log_audit($pdo, $user, 'CLAIM_' . strtoupper($action), 'claims', (string)$id, $c['claim_no']);
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }
    json_response(['error' => 'Method not allowed.'], 405);
}


function handle_comments(PDO $pdo, string $method, array $user): never
{
    if (!has_perm($user, 'consultation.view') && !has_perm($user, 'lab.view') && !has_perm($user, 'radiology.view')
        && !has_perm($user, 'pharmacy.view') && !has_perm($user, 'nursing.view') && !has_perm($user, 'visits.view')) {
        json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
    }
    $types = ['lab', 'radiology', 'prescription', 'visit'];
    if ($method === 'GET') {
        $type = (string)($_GET['type'] ?? '');
        if (!in_array($type, $types, true)) json_response(['error' => 'Invalid thread type.'], 400);
        if (isset($_GET['counts'])) {
            $rows = $pdo->prepare('SELECT ref_id, COUNT(*) AS n FROM order_comments WHERE ref_type = ? GROUP BY ref_id');
            $rows->execute([$type]);
            $out = [];
            foreach ($rows->fetchAll() as $r) $out[(string)$r['ref_id']] = (int)$r['n'];
            json_response($out);
        }
        $id = (int)($_GET['id'] ?? 0);
        $stmt = $pdo->prepare('SELECT c.id, c.body, c.created_at, c.author_id, u.full_name AS author_name, u.role AS author_role FROM order_comments c JOIN users u ON u.id = c.author_id WHERE c.ref_type = ? AND c.ref_id = ? ORDER BY c.id ASC');
        $stmt->execute([$type, $id]);
        $rows = $stmt->fetchAll();
        if ($rows) {
            $pdo->prepare('INSERT INTO thread_reads (user_id, ref_type, ref_id, last_id) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, ref_type, ref_id) DO UPDATE SET last_id = excluded.last_id')
                ->execute([$user['uid'], $type, $id, (int)end($rows)['id']]);
        }
        json_response($rows);
    }
    if ($method === 'POST') {
        $b = read_json_body();
        $type = (string)($b['type'] ?? '');
        $id = (int)($b['id'] ?? 0);
        $text = trim((string)($b['body'] ?? ''));
        if (!in_array($type, $types, true) || $id <= 0) json_response(['error' => 'Invalid thread.'], 400);
        if ($text === '' || strlen($text) > 1000) json_response(['error' => 'Write a message of up to 1000 characters.'], 400);
        $pdo->prepare('INSERT INTO order_comments (ref_type, ref_id, author_id, body) VALUES (?, ?, ?, ?)')->execute([$type, $id, $user['uid'], $text]);
        $pdo->prepare('INSERT INTO thread_reads (user_id, ref_type, ref_id, last_id) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, ref_type, ref_id) DO UPDATE SET last_id = excluded.last_id')
            ->execute([$user['uid'], $type, $id, (int)$pdo->lastInsertId()]);
        log_audit($pdo, $user, 'COMMENT_ADDED', 'order_comments', "$type:$id", substr($text, 0, 120));
        bump_sync_rev($pdo);
        json_response(['ok' => true], 201);
    }
    json_response(['error' => 'Method not allowed.'], 405);
}


/** Unread messages addressed to this user: department members, the order owner and anyone who already took part. */
function unread_message_alerts(PDO $pdo, array $user): array
{
    $uid = (int)$user['uid'];
    $rows = $pdo->query("
        SELECT c.ref_type, c.ref_id, COUNT(*) AS n, MAX(c.id) AS last_id
        FROM order_comments c
        LEFT JOIN thread_reads r ON r.user_id = $uid AND r.ref_type = c.ref_type AND r.ref_id = c.ref_id
        WHERE c.author_id != $uid AND c.id > COALESCE(r.last_id, 0)
        GROUP BY c.ref_type, c.ref_id ORDER BY MAX(c.id) DESC LIMIT 40
    ")->fetchAll();
    $alerts = [];
    foreach ($rows as $r) {
        $type = $r['ref_type'];
        $id = (int)$r['ref_id'];
        $joined = (int)$pdo->query("SELECT COUNT(*) FROM order_comments WHERE ref_type = " . $pdo->quote($type) . " AND ref_id = $id AND author_id = $uid")->fetchColumn() > 0;
        $mine = false;
        $label = '';
        if ($type === 'lab') {
            $o = $pdo->query("SELECT request_no, test_name, requested_by FROM lab_requests WHERE id = $id")->fetch();
            if (!$o) continue;
            $mine = has_perm($user, 'lab.process') || (int)$o['requested_by'] === $uid;
            $label = "{$o['test_name']} ({$o['request_no']})";
        } elseif ($type === 'radiology') {
            $o = $pdo->query("SELECT request_no, exam_name, requested_by FROM imaging_requests WHERE id = $id")->fetch();
            if (!$o) continue;
            $mine = has_perm($user, 'radiology.process') || (int)$o['requested_by'] === $uid;
            $label = "{$o['exam_name']} ({$o['request_no']})";
        } elseif ($type === 'prescription') {
            $o = $pdo->query("SELECT rx_no, doctor_id FROM prescriptions WHERE id = $id")->fetch();
            if (!$o) continue;
            $mine = has_perm($user, 'pharmacy.dispense') || (int)$o['doctor_id'] === $uid;
            $label = $o['rx_no'];
        } else {
            $o = $pdo->query("SELECT e.visit_no, e.doctor_id, e.created_by, p.full_name FROM encounters e JOIN patients p ON p.id = e.patient_id WHERE e.id = $id")->fetch();
            if (!$o) continue;
            $mine = (int)$o['doctor_id'] === $uid || (int)$o['created_by'] === $uid || has_perm($user, 'nursing.record') || has_perm($user, 'visits.create');
            $label = "{$o['visit_no']} · {$o['full_name']}";
        }
        if (!$mine && !$joined) continue;
        $last = $pdo->query('SELECT c.body, u.full_name FROM order_comments c JOIN users u ON u.id = c.author_id WHERE c.id = ' . (int)$r['last_id'])->fetch();
        $alerts[] = [
            'type' => 'info', 'category' => 'New message',
            'message' => "{$last['full_name']} wrote on $label: " . substr((string)$last['body'], 0, 90) . ((int)$r['n'] > 1 ? " (+" . ((int)$r['n'] - 1) . ' more)' : ''),
            'ref_type' => $type, 'ref_id' => $id,
        ];
    }
    return $alerts;
}


/** Break-glass treatment: with active emergency access, an unpaid visit can be treated now and billed later. */
function handle_emergency_visit(PDO $pdo, ?int $id, array $user): never
{
    if (!has_perm($user, 'emergency.active')) {
        json_response(['error' => 'Turn on emergency access first (red button at the top).'], 403);
    }
    if (!has_perm($user, 'nursing.record') && !has_perm($user, 'consultation.write')) {
        json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
    }
    $enc = $id ? $pdo->query("SELECT e.*, p.full_name FROM encounters e JOIN patients p ON p.id = e.patient_id WHERE e.id = $id")->fetch() : false;
    if (!$enc) json_response(['error' => 'Visit not found.'], 404);
    if ($enc['status'] === 'Completed') json_response(['error' => 'This visit is already completed.'], 409);
    $body = read_json_body();
    $toDoctor = ($body['send_to'] ?? 'nursing') === 'doctor' && has_perm($user, 'consultation.write');
    $pdo->prepare("UPDATE encounters SET visit_type = 'Emergency', approval_status = 'Approved', status = ? WHERE id = ?")
        ->execute([$toDoctor ? 'Waiting Doctor' : 'Registered', $id]);
    $pdo->prepare("UPDATE patients SET status = 'Active' WHERE id = ?")->execute([$enc['patient_id']]);
    $em = $pdo->query('SELECT reason FROM emergency_access_logs WHERE user_id = ' . (int)$user['uid'] . ' ORDER BY id DESC LIMIT 1')->fetch();
    log_audit($pdo, $user, 'EMERGENCY_VISIT_STARTED', 'encounters', (string)$id, "{$enc['visit_no']} {$enc['full_name']} treated before payment. Reason: " . ($em['reason'] ?? ''));
    bump_sync_rev($pdo);
    json_response(['ok' => true, 'status' => $toDoctor ? 'Waiting Doctor' : 'Registered']);
}
