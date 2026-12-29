<?php
declare(strict_types=1);

function handle_patients(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'patients.delete_unused');
        $p = $pdo->query("SELECT id, mrn, full_name FROM patients WHERE id = $id")->fetch();
        if (!$p) json_response(['error' => 'Patient not found.'], 404);
        $visits = (int)$pdo->query("SELECT COUNT(*) FROM encounters WHERE patient_id = $id")->fetchColumn();
        $claims = (int)$pdo->query("SELECT COUNT(*) FROM patient_merge_requests WHERE primary_id = $id OR duplicate_id = $id")->fetchColumn();
        if ($visits > 0 || $claims > 0) {
            json_response(['error' => 'This patient has visits or merge history and cannot be deleted. Use Merge for duplicates.'], 409);
        }
        $pdo->prepare('DELETE FROM patients WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'PATIENT_DELETED_UNUSED', 'patients', (string)$id, "{$p['mrn']} {$p['full_name']} deleted (no visits)");
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($method === 'GET') {
        require_perm($user, 'patients.view');
        if ($id !== null) {
            $stmt = $pdo->prepare('SELECT * FROM patients WHERE id = ?');
            $stmt->execute([$id]);
            $p = $stmt->fetch();
            if (!$p) json_response(['error' => 'Patient not found.'], 404);

            $enc = $pdo->prepare('SELECT e.*, u.full_name AS doctor_name FROM encounters e LEFT JOIN users u ON u.id = e.doctor_id WHERE e.patient_id = ? ORDER BY e.id DESC');
            $enc->execute([$id]);
            $p['encounters'] = $enc->fetchAll();

            if (has_perm($user, 'patients.clinical_history')) {
                $vitals = $pdo->prepare('SELECT n.*, e.visit_no FROM nursing_assessments n JOIN encounters e ON e.id = n.encounter_id WHERE n.patient_id = ? ORDER BY n.id DESC LIMIT 10');
                $vitals->execute([$id]);
                $p['vitals_history'] = $vitals->fetchAll();

                $cons = $pdo->prepare('SELECT c.*, e.visit_no, u.full_name AS doctor_name FROM consultations c JOIN encounters e ON e.id = c.encounter_id LEFT JOIN users u ON u.id = c.doctor_id WHERE c.patient_id = ? ORDER BY c.id DESC LIMIT 10');
                $cons->execute([$id]);
                $p['consultations'] = $cons->fetchAll();

                // Laboratory & Radiology Integrity: only Verified results/reports appear as final
                $labs = $pdo->prepare("SELECT l.*, e.visit_no, CASE WHEN l.status = 'Verified' THEN 1 ELSE 0 END AS is_final FROM lab_requests l JOIN encounters e ON e.id = l.encounter_id WHERE l.patient_id = ? ORDER BY l.id DESC LIMIT 15");
                $labs->execute([$id]);
                $labRows = $labs->fetchAll();
                foreach ($labRows as &$lr) {
                    if ((int)$lr['is_final'] === 0 && !has_perm($user, 'lab.process')) {
                        $lr['result_value'] = 'Pending Verification';
                    }
                }
                $p['lab_history'] = $labRows;

                $rads = $pdo->prepare("SELECT r.*, e.visit_no, CASE WHEN r.status = 'Verified' THEN 1 ELSE 0 END AS is_final FROM imaging_requests r JOIN encounters e ON e.id = r.encounter_id WHERE r.patient_id = ? ORDER BY r.id DESC LIMIT 15");
                $rads->execute([$id]);
                $radRows = $rads->fetchAll();
                foreach ($radRows as &$rr) {
                    if ((int)$rr['is_final'] === 0 && !has_perm($user, 'radiology.process')) {
                        $rr['findings'] = 'Pending Verification';
                        $rr['impression'] = 'Pending Verification';
                    }
                }
                $p['imaging_history'] = $radRows;

                $rxs = $pdo->prepare('SELECT p.*, e.visit_no FROM prescriptions p JOIN encounters e ON e.id = p.encounter_id WHERE p.patient_id = ? ORDER BY p.id DESC LIMIT 15');
                $rxs->execute([$id]);
                $p['prescriptions'] = $rxs->fetchAll();
            }

            json_response($p);
        }

        $q = trim((string)($_GET['q'] ?? ''));
        if ($q !== '') {
            $like = '%' . $q . '%';
            $stmt = $pdo->prepare('SELECT * FROM patients WHERE merged_into IS NULL AND (full_name LIKE ? OR mrn LIKE ? OR phone LIKE ? OR national_id LIKE ? OR id IN (SELECT patient_id FROM mrn_aliases WHERE old_mrn LIKE ?)) ORDER BY id DESC LIMIT 100');
            $stmt->execute([$like, $like, $like, $like, $like]);
            json_response($stmt->fetchAll());
        }
        json_response($pdo->query('SELECT * FROM patients WHERE merged_into IS NULL ORDER BY id DESC LIMIT 200')->fetchAll());
    }

    $body = read_json_body();

    if ($method === 'POST') {
        require_perm($user, 'patients.create');
        $firstName = trim((string)($body['first_name'] ?? ''));
        $middleName = trim((string)($body['middle_name'] ?? ''));
        $lastName = trim((string)($body['last_name'] ?? ''));
        $fullName = trim((string)($body['full_name'] ?? ''));
        if ($fullName === '' && ($firstName !== '' || $lastName !== '')) {
            $fullName = trim("$firstName $middleName $lastName");
            $fullName = preg_replace('/\s+/', ' ', $fullName);
        }
        $phone = trim((string)($body['phone'] ?? ''));
        $nationalId = trim((string)($body['national_id'] ?? ''));
        if ($fullName === '') {
            json_response(['error' => 'Patient name is required.'], 400);
        }

        // BR-004: Prevent duplicate patient registration
        if ($nationalId !== '') {
            $dup = $pdo->prepare('SELECT mrn, full_name FROM patients WHERE national_id = ?');
            $dup->execute([$nationalId]);
            if ($row = $dup->fetch()) {
                json_response(['error' => "Duplicate patient detected: {$row['full_name']} ({$row['mrn']}) already uses this ID."], 409);
            }
        }
        if ($phone !== '' && empty($body['allow_duplicate_phone'])) {
            $dup = $pdo->prepare('SELECT mrn, full_name FROM patients WHERE LOWER(full_name) = LOWER(?) AND phone = ?');
            $dup->execute([$fullName, $phone]);
            if ($row = $dup->fetch()) {
                json_response(['error' => "Patient {$row['full_name']} ({$row['mrn']}) with this phone number is already registered."], 409);
            }
        }

        $prefix = (string)($pdo->query("SELECT v FROM system_settings WHERE k = 'mrn_prefix'")->fetchColumn() ?: 'PAT');
        $mrn = next_ref($pdo, $prefix, 'patients');

        $stmt = $pdo->prepare('INSERT INTO patients (mrn, full_name, first_name, middle_name, last_name, dob, gender, marital_status, nationality, phone, alt_phone, email, national_id, address, region, district, ward, street, blood_group, payment_category, insurance_provider, insurance_number, insurance_principal, insurance_expiry, insurance_verified, next_of_kin_name, next_of_kin_phone, next_of_kin_relation, next_of_kin_address, allergies, chronic_conditions, medical_alerts, classification, disability_status, referral_type, referring_facility, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $mrn,
            $fullName,
            $firstName,
            $middleName,
            $lastName,
            trim((string)($body['dob'] ?? '')),
            trim((string)($body['gender'] ?? 'Other')),
            trim((string)($body['marital_status'] ?? '')),
            trim((string)($body['nationality'] ?? 'Tanzanian')),
            $phone,
            trim((string)($body['alt_phone'] ?? '')),
            trim((string)($body['email'] ?? '')),
            $nationalId,
            trim((string)($body['address'] ?? '')),
            trim((string)($body['region'] ?? '')),
            trim((string)($body['district'] ?? '')),
            trim((string)($body['ward'] ?? '')),
            trim((string)($body['street'] ?? '')),
            trim((string)($body['blood_group'] ?? '')),
            trim((string)($body['payment_category'] ?? 'Cash')),
            trim((string)($body['insurance_provider'] ?? '')),
            trim((string)($body['insurance_number'] ?? '')),
            trim((string)($body['insurance_principal'] ?? '')),
            trim((string)($body['insurance_expiry'] ?? '')),
            trim((string)($body['insurance_verified'] ?? 'Pending')),
            trim((string)($body['next_of_kin_name'] ?? '')),
            trim((string)($body['next_of_kin_phone'] ?? '')),
            trim((string)($body['next_of_kin_relation'] ?? '')),
            trim((string)($body['next_of_kin_address'] ?? '')),
            trim((string)($body['allergies'] ?? '')),
            trim((string)($body['chronic_conditions'] ?? '')),
            trim((string)($body['medical_alerts'] ?? '')),
            trim((string)($body['classification'] ?? 'Adult')),
            trim((string)($body['disability_status'] ?? 'None')),
            trim((string)($body['referral_type'] ?? 'Walk-in')),
            trim((string)($body['referring_facility'] ?? '')),
            trim((string)($body['notes'] ?? '')),
            'Inactive',
        ]);
        $newId = (int)$pdo->lastInsertId();
        log_audit($pdo, $user, 'PATIENT_REGISTERED', 'patients', (string)$newId, "Registered $fullName ($mrn) [Inactive - Awaiting Approval]");
        bump_sync_rev($pdo);
        json_response($pdo->query('SELECT * FROM patients WHERE id = ' . $newId)->fetch(), 201);
    }

    if ($method === 'PUT' && $id !== null) {
        require_perm($user, 'patients.edit');
        $firstName = trim((string)($body['first_name'] ?? ''));
        $middleName = trim((string)($body['middle_name'] ?? ''));
        $lastName = trim((string)($body['last_name'] ?? ''));
        $fullName = trim((string)($body['full_name'] ?? ''));
        if ($fullName === '' && ($firstName !== '' || $lastName !== '')) {
            $fullName = preg_replace('/\s+/', ' ', trim("$firstName $middleName $lastName"));
        }
        if ($fullName === '') json_response(['error' => 'Patient full name is required.'], 400);
        $stmt = $pdo->prepare('UPDATE patients SET full_name = ?, first_name = ?, middle_name = ?, last_name = ?, dob = ?, gender = ?, marital_status = ?, nationality = ?, phone = ?, alt_phone = ?, email = ?, national_id = ?, address = ?, region = ?, district = ?, ward = ?, street = ?, blood_group = ?, payment_category = ?, insurance_provider = ?, insurance_number = ?, insurance_principal = ?, insurance_expiry = ?, insurance_verified = ?, next_of_kin_name = ?, next_of_kin_phone = ?, next_of_kin_relation = ?, next_of_kin_address = ?, allergies = ?, chronic_conditions = ?, medical_alerts = ?, classification = ?, disability_status = ?, referral_type = ?, referring_facility = ?, notes = ?, status = ? WHERE id = ?');
        $stmt->execute([
            $fullName,
            $firstName,
            $middleName,
            $lastName,
            trim((string)($body['dob'] ?? '')),
            trim((string)($body['gender'] ?? 'Other')),
            trim((string)($body['marital_status'] ?? '')),
            trim((string)($body['nationality'] ?? 'Tanzanian')),
            trim((string)($body['phone'] ?? '')),
            trim((string)($body['alt_phone'] ?? '')),
            trim((string)($body['email'] ?? '')),
            trim((string)($body['national_id'] ?? '')),
            trim((string)($body['address'] ?? '')),
            trim((string)($body['region'] ?? '')),
            trim((string)($body['district'] ?? '')),
            trim((string)($body['ward'] ?? '')),
            trim((string)($body['street'] ?? '')),
            trim((string)($body['blood_group'] ?? '')),
            trim((string)($body['payment_category'] ?? 'Cash')),
            trim((string)($body['insurance_provider'] ?? '')),
            trim((string)($body['insurance_number'] ?? '')),
            trim((string)($body['insurance_principal'] ?? '')),
            trim((string)($body['insurance_expiry'] ?? '')),
            trim((string)($body['insurance_verified'] ?? 'Pending')),
            trim((string)($body['next_of_kin_name'] ?? '')),
            trim((string)($body['next_of_kin_phone'] ?? '')),
            trim((string)($body['next_of_kin_relation'] ?? '')),
            trim((string)($body['next_of_kin_address'] ?? '')),
            trim((string)($body['allergies'] ?? '')),
            trim((string)($body['chronic_conditions'] ?? '')),
            trim((string)($body['medical_alerts'] ?? '')),
            trim((string)($body['classification'] ?? 'Adult')),
            trim((string)($body['disability_status'] ?? 'None')),
            trim((string)($body['referral_type'] ?? 'Walk-in')),
            trim((string)($body['referring_facility'] ?? '')),
            trim((string)($body['notes'] ?? '')),
            trim((string)($body['status'] ?? 'Active')),
            $id,
        ]);
        $row = $pdo->query('SELECT * FROM patients WHERE id = ' . $id)->fetch();
        if (!$row) json_response(['error' => 'Patient not found.'], 404);
        log_audit($pdo, $user, 'PATIENT_UPDATED', 'patients', (string)$id, "Updated {$row['mrn']}");
        bump_sync_rev($pdo);
        json_response($row);
    }

    json_response(['error' => 'Method not allowed.'], 405);
}
function handle_encounters(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'visits.cancel');
        $e = $pdo->query("SELECT id, visit_no, status FROM encounters WHERE id = $id")->fetch();
        if (!$e) json_response(['error' => 'Visit not found.'], 404);
        $busy = 0;
        foreach (['nursing_assessments', 'consultations', 'lab_requests', 'imaging_requests', 'prescriptions'] as $t) {
            $busy += (int)$pdo->query("SELECT COUNT(*) FROM $t WHERE encounter_id = $id")->fetchColumn();
        }
        $paid = (float)$pdo->query("SELECT COALESCE(SUM(paid_amount), 0) FROM invoices WHERE encounter_id = $id")->fetchColumn();
        if ($busy > 0 || $paid > 0.01) {
            json_response(['error' => 'This visit already has clinical activity or payments and cannot be cancelled.'], 409);
        }
        foreach ($pdo->query("SELECT id FROM invoices WHERE encounter_id = $id")->fetchAll(PDO::FETCH_COLUMN) as $iid) {
            $pdo->prepare('DELETE FROM invoice_items WHERE invoice_id = ?')->execute([$iid]);
        }
        $pdo->prepare('DELETE FROM invoices WHERE encounter_id = ?')->execute([$id]);
        $pdo->prepare('DELETE FROM encounters WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'VISIT_CANCELLED', 'encounters', (string)$id, "{$e['visit_no']} cancelled (no activity)");
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($method === 'GET') {
        require_perm($user, 'visits.view');
        $status = trim((string)($_GET['status'] ?? ''));
        $sql = "SELECT e.*, p.mrn, p.full_name AS patient_name, p.gender, p.dob, p.phone AS patient_phone, p.allergies, u.full_name AS doctor_name
                FROM encounters e
                JOIN patients p ON p.id = e.patient_id
                LEFT JOIN users u ON u.id = e.doctor_id
                WHERE 1=1";
        $params = [];
        if ($status !== '') {
            $sql .= ' AND e.status = ?';
            $params[] = $status;
        }
        // Department restriction: restrict if user has a specific department and lacks visits.all_departments
        $userDept = trim((string)($user['department'] ?? ''));
        if ($userDept !== '' && $userDept !== 'All Departments' && $userDept !== 'Administration' && !has_perm($user, 'visits.all_departments')) {
            if ($userDept === 'General Outpatient' || $userDept === 'Nursing & Triage') {
                $sql .= " AND e.department IN ('General Outpatient', 'Nursing & Triage')";
            } else {
                $sql .= ' AND e.department = ?';
                $params[] = $userDept;
            }
        }
        $sql .= ' ORDER BY e.id DESC LIMIT 150';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        json_response($stmt->fetchAll());
    }

    $body = read_json_body();

    if ($method === 'POST') {
        require_perm($user, 'visits.create');
        $patientId = (int)($body['patient_id'] ?? 0);
        if ($patientId <= 0) json_response(['error' => 'Patient is required to create a visit.'], 400);

        $pt = $pdo->query("SELECT payment_category FROM patients WHERE id = $patientId AND merged_into IS NULL")->fetch();
        if (!$pt) json_response(['error' => 'Patient not found.'], 404);
        $visitCategory = trim((string)($body['payment_category'] ?? '')) ?: ($pt['payment_category'] ?: 'Cash');
        $visitNo = next_ref($pdo, 'VIS', 'encounters');
        $approvalStatus = 'Pending Approval';
        $stmt = $pdo->prepare('INSERT INTO encounters (visit_no, patient_id, department, doctor_id, visit_type, payment_category, chief_reason, status, approval_status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $visitNo,
            $patientId,
            trim((string)($body['department'] ?? 'General Outpatient')),
            !empty($body['doctor_id']) ? (int)$body['doctor_id'] : null,
            trim((string)($body['visit_type'] ?? 'Outpatient')),
            $visitCategory,
            trim((string)($body['chief_reason'] ?? '')),
            trim((string)($body['status'] ?? 'Registered')),
            $approvalStatus,
            $user['uid'],
        ]);
        $newId = (int)$pdo->lastInsertId();
        if ($approvalStatus === 'Approved') {
            $pdo->prepare("UPDATE patients SET status = 'Active' WHERE id = ?")->execute([$patientId]);
        }
        log_audit($pdo, $user, 'VISIT_CREATED', 'encounters', (string)$newId, "Created visit $visitNo ($approvalStatus)");
        bump_sync_rev($pdo);
        $row = $pdo->query("SELECT e.*, p.mrn, p.full_name AS patient_name, u.full_name AS doctor_name FROM encounters e JOIN patients p ON p.id = e.patient_id LEFT JOIN users u ON u.id = e.doctor_id WHERE e.id = $newId")->fetch();
        json_response($row, 201);
    }

    if (($method === 'PATCH' || $method === 'PUT') && $id !== null) {
        require_perm($user, 'visits.update', 'billing.collect_payment', 'billing.approve_adjustment');
        $canUpdateVisit = has_perm($user, 'visits.update');
        $existing = $pdo->prepare('SELECT * FROM encounters WHERE id = ?');
        $existing->execute([$id]);
        $enc = $existing->fetch();
        if (!$enc) json_response(['error' => 'Visit not found.'], 404);

        $newStatus = $canUpdateVisit ? trim((string)($body['status'] ?? $enc['status'])) : $enc['status'];
        $newApproval = trim((string)($body['approval_status'] ?? $enc['approval_status']));
        if ($newApproval === 'Approved' && $enc['approval_status'] !== 'Approved') {
            require_perm($user, 'billing.collect_payment', 'billing.approve_adjustment');
        }
        $completedAt = $newStatus === 'Completed' ? ($enc['completed_at'] ?: date('Y-m-d H:i:s')) : $enc['completed_at'];
        $stmt = $pdo->prepare('UPDATE encounters SET department = ?, doctor_id = ?, status = ?, approval_status = ?, completed_at = ? WHERE id = ?');
        $stmt->execute([
            $canUpdateVisit ? trim((string)($body['department'] ?? $enc['department'])) : $enc['department'],
            ($canUpdateVisit && isset($body['doctor_id'])) ? ((int)$body['doctor_id'] ?: null) : $enc['doctor_id'],
            $newStatus,
            $newApproval,
            $completedAt,
            $id,
        ]);
        if ($newApproval === 'Approved') {
            $pdo->prepare("UPDATE patients SET status = 'Active' WHERE id = ?")->execute([$enc['patient_id']]);
        }
        log_audit($pdo, $user, 'VISIT_STATUS_CHANGED', 'encounters', (string)$id, "{$enc['visit_no']} -> $newStatus ($newApproval)");
        bump_sync_rev($pdo);
        $row = $pdo->query("SELECT e.*, p.mrn, p.full_name AS patient_name, u.full_name AS doctor_name FROM encounters e JOIN patients p ON p.id = e.patient_id LEFT JOIN users u ON u.id = e.doctor_id WHERE e.id = $id")->fetch();
        json_response($row);
    }

    json_response(['error' => 'Method not allowed.'], 405);
}
function handle_services(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'services.manage');
        $used = (int)$pdo->query("SELECT COUNT(*) FROM invoice_items WHERE service_id = $id")->fetchColumn()
            + (int)$pdo->query("SELECT COUNT(*) FROM lab_requests WHERE service_id = $id")->fetchColumn()
            + (int)$pdo->query("SELECT COUNT(*) FROM imaging_requests WHERE service_id = $id")->fetchColumn();
        if ($used > 0) json_response(['error' => 'This service has already been used on invoices or orders. Deactivate it instead.'], 409);
        $pdo->prepare('DELETE FROM services WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'SERVICE_DELETED_UNUSED', 'services', (string)$id, 'Deleted unused service');
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($method === 'GET') {
        $cat = trim((string)($_GET['category'] ?? ''));
        if ($cat !== '') {
            $stmt = $pdo->prepare('SELECT * FROM services WHERE category = ? AND is_active = 1 ORDER BY name ASC');
            $stmt->execute([$cat]);
            json_response($stmt->fetchAll());
        }
        json_response($pdo->query('SELECT * FROM services ORDER BY category ASC, name ASC')->fetchAll());
    }

    require_perm($user, 'services.manage');
    $body = read_json_body();

    if ($method === 'POST') {
        $code = trim((string)($body['code'] ?? ''));
        $name = trim((string)($body['name'] ?? ''));
        $category = trim((string)($body['category'] ?? 'General'));
        $price = (float)($body['price'] ?? 0);
        if ($code === '' || $name === '') json_response(['error' => 'Service code and name are required.'], 400);
        $stmt = $pdo->prepare('INSERT INTO services (code, name, category, price, unit, reference_range) VALUES (?, ?, ?, ?, ?, ?)');
        $stmt->execute([$code, $name, $category, $price, trim((string)($body['unit'] ?? '')), trim((string)($body['reference_range'] ?? ''))]);
        $newId = (int)$pdo->lastInsertId();
        log_audit($pdo, $user, 'SERVICE_CREATED', 'services', (string)$newId, "$code - $name ($price)");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT * FROM services WHERE id = $newId")->fetch(), 201);
    }

    if ($method === 'PUT' && $id !== null) {
        $stmt = $pdo->prepare('UPDATE services SET name = ?, category = ?, price = ?, unit = ?, reference_range = ?, is_active = ? WHERE id = ?');
        $stmt->execute([
            trim((string)($body['name'] ?? '')),
            trim((string)($body['category'] ?? 'General')),
            (float)($body['price'] ?? 0),
            trim((string)($body['unit'] ?? '')),
            trim((string)($body['reference_range'] ?? '')),
            isset($body['is_active']) ? (int)$body['is_active'] : 1,
            $id,
        ]);
        log_audit($pdo, $user, 'SERVICE_UPDATED', 'services', (string)$id, 'Updated service catalogue');
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT * FROM services WHERE id = $id")->fetch());
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_invoices(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'billing.cancel_invoice');
        $inv = $pdo->query("SELECT * FROM invoices WHERE id = $id")->fetch();
        if (!$inv) json_response(['error' => 'Invoice not found.'], 404);
        if ((float)$inv['paid_amount'] > 0.01) json_response(['error' => 'This invoice already has payments. Use a refund instead.'], 409);
        if (!empty($inv['claim_id'])) json_response(['error' => 'This invoice is part of an insurance claim.'], 409);
        $linked = (int)$pdo->query("SELECT COUNT(*) FROM lab_requests WHERE invoice_id = $id AND status NOT IN ('Cancelled')")->fetchColumn()
            + (int)$pdo->query("SELECT COUNT(*) FROM imaging_requests WHERE invoice_id = $id AND status NOT IN ('Cancelled')")->fetchColumn()
            + (int)$pdo->query("SELECT COUNT(*) FROM prescriptions WHERE invoice_id = $id")->fetchColumn();
        if ($linked > 0) json_response(['error' => 'This invoice belongs to a lab, imaging or pharmacy order. Cancel that order instead.'], 409);
        $pdo->prepare('DELETE FROM invoice_items WHERE invoice_id = ?')->execute([$id]);
        $pdo->prepare('DELETE FROM invoices WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'INVOICE_CANCELLED', 'invoices', (string)$id, "{$inv['invoice_no']} cancelled (unpaid, unused)");
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($method === 'GET') {
        require_perm($user, 'billing.view');
        if ($id !== null) {
            $inv = $pdo->query("SELECT i.*, p.mrn, p.full_name AS patient_name, p.phone AS patient_phone, e.visit_no FROM invoices i JOIN patients p ON p.id = i.patient_id LEFT JOIN encounters e ON e.id = i.encounter_id WHERE i.id = $id")->fetch();
            if (!$inv) json_response(['error' => 'Invoice not found.'], 404);
            $inv['items'] = $pdo->query("SELECT * FROM invoice_items WHERE invoice_id = $id")->fetchAll();
            $inv['payments'] = $pdo->query("SELECT pm.*, u.full_name AS received_by_name FROM payments pm LEFT JOIN users u ON u.id = pm.received_by WHERE pm.invoice_id = $id ORDER BY pm.id DESC")->fetchAll();
            json_response($inv);
        }
        $rows = $pdo->query("SELECT i.*, p.mrn, p.full_name AS patient_name, e.visit_no FROM invoices i JOIN patients p ON p.id = i.patient_id LEFT JOIN encounters e ON e.id = i.encounter_id ORDER BY i.id DESC LIMIT 150")->fetchAll();
        json_response($rows);
    }

    $body = read_json_body();

    if ($method === 'POST') {
        require_perm($user, 'billing.create_invoice');
        $patientId = (int)($body['patient_id'] ?? 0);
        $items = $body['items'] ?? [];
        if ($patientId <= 0 || !is_array($items) || count($items) === 0) {
            json_response(['error' => 'Patient and at least one service item are required.'], 400);
        }
        $subtotal = 0.0;
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? 1));
            $unitPrice = (float)($it['unit_price'] ?? 0);
            $subtotal += $qty * $unitPrice;
        }
        $discount = max(0.0, (float)($body['discount'] ?? 0));
        if ($discount > 0) {
            require_perm($user, 'billing.approve_adjustment');
        }
        $total = max(0.0, $subtotal - $discount);
        $invNo = next_ref($pdo, 'INV', 'invoices');

        $stmt = $pdo->prepare('INSERT INTO invoices (invoice_no, patient_id, encounter_id, payment_category, subtotal, discount, total_amount, paid_amount, balance, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)');
        $stmt->execute([
            $invNo,
            $patientId,
            !empty($body['encounter_id']) ? (int)$body['encounter_id'] : null,
            trim((string)($body['payment_category'] ?? 'Cash')),
            $subtotal,
            $discount,
            $total,
            $total,
            $total <= 0 ? 'Paid' : 'Unpaid',
            $user['uid'],
        ]);
        $invId = (int)$pdo->lastInsertId();

        $itStmt = $pdo->prepare('INSERT INTO invoice_items (invoice_id, service_id, description, qty, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?)');
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? 1));
            $unitPrice = (float)($it['unit_price'] ?? 0);
            $itStmt->execute([
                $invId,
                !empty($it['service_id']) ? (int)$it['service_id'] : null,
                trim((string)($it['description'] ?? 'Hospital Service')),
                $qty,
                $unitPrice,
                $qty * $unitPrice,
            ]);
        }

        log_audit($pdo, $user, 'INVOICE_CREATED', 'invoices', (string)$invId, "$invNo Total: $total");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT i.*, p.mrn, p.full_name AS patient_name, e.visit_no FROM invoices i JOIN patients p ON p.id = i.patient_id LEFT JOIN encounters e ON e.id = i.encounter_id WHERE i.id = $invId")->fetch(), 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        $inv = $pdo->query("SELECT * FROM invoices WHERE id = $id")->fetch();
        if (!$inv) json_response(['error' => 'Invoice not found.'], 404);

        $action = trim((string)($body['action'] ?? 'payment'));
        if ($action === 'authorize') {
            require_perm($user, 'billing.collect_payment', 'billing.approve_adjustment');
            $why = trim((string)($body['reason'] ?? ''));
            if (strlen($why) < 5) json_response(['error' => 'A reason is required to authorise service before payment.'], 400);
            $pdo->prepare('UPDATE invoices SET service_authorized = 1, authorized_by = ?, authorized_reason = ? WHERE id = ?')->execute([$user['uid'], $why, $id]);
            if (!empty($inv['encounter_id'])) {
                $pdo->prepare("UPDATE encounters SET approval_status = 'Approved' WHERE id = ?")->execute([$inv['encounter_id']]);
                $pdo->prepare("UPDATE patients SET status = 'Active' WHERE id = ?")->execute([$inv['patient_id']]);
            }
            log_audit($pdo, $user, 'SERVICE_AUTHORIZED_UNPAID', 'invoices', (string)$id, "{$inv['invoice_no']}: $why");
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }
        if ($action === 'payment') {
            require_perm($user, 'billing.collect_payment');
            $amount = (float)($body['amount'] ?? 0);
            if ($amount <= 0) json_response(['error' => 'Payment amount must be positive.'], 400);
            if ($amount > (float)$inv['balance'] + 0.01) json_response(['error' => 'Payment exceeds the outstanding balance of ' . number_format((float)$inv['balance']) . '.'], 400);
            $receiptNo = next_ref($pdo, 'RCP', 'payments');
            $pMethod = trim((string)($body['payment_method'] ?? 'Cash'));

            $pmStmt = $pdo->prepare('INSERT INTO payments (receipt_no, invoice_id, patient_id, amount, payment_method, tx_type, notes, received_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
            $pmStmt->execute([$receiptNo, $id, $inv['patient_id'], $amount, $pMethod, 'Payment', trim((string)($body['notes'] ?? '')), $user['uid']]);

            $newPaid = (float)$inv['paid_amount'] + $amount;
            $newBalance = max(0.0, (float)$inv['total_amount'] - $newPaid);
            $newStatus = $newBalance <= 0.01 ? 'Paid' : 'Partial';
            $pdo->prepare('UPDATE invoices SET paid_amount = ?, balance = ?, status = ? WHERE id = ?')->execute([$newPaid, $newBalance, $newStatus, $id]);

            // Auto-approve patient & visit upon payment so Nursing/Triage receives the patient
            if ($newStatus === 'Paid') {
                $pdo->prepare("UPDATE patients SET status = 'Active' WHERE id = ?")->execute([$inv['patient_id']]);
                if (!empty($inv['encounter_id'])) {
                    $pdo->prepare("UPDATE encounters SET approval_status = 'Approved' WHERE id = ?")->execute([$inv['encounter_id']]);
                }
            }

            log_audit($pdo, $user, 'PAYMENT_RECEIVED', 'payments', $receiptNo, "Invoice {$inv['invoice_no']} paid $amount via $pMethod (Patient Approved)");
            bump_sync_rev($pdo);
            json_response(['receipt_no' => $receiptNo, 'status' => $newStatus, 'paid_amount' => $newPaid, 'balance' => $newBalance]);
        }

        if ($action === 'refund') {
            require_perm($user, 'billing.approve_adjustment');
            $amount = (float)($body['amount'] ?? 0);
            if ($amount <= 0 || $amount > (float)$inv['paid_amount']) {
                json_response(['error' => 'Refund amount must be between 0 and paid amount.'], 400);
            }
            $receiptNo = next_ref($pdo, 'RCP', 'payments');
            $pmStmt = $pdo->prepare('INSERT INTO payments (receipt_no, invoice_id, patient_id, amount, payment_method, tx_type, notes, received_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
            $pmStmt->execute([$receiptNo, $id, $inv['patient_id'], -$amount, trim((string)($body['payment_method'] ?? 'Cash')), 'Refund', trim((string)($body['notes'] ?? 'Authorized refund')), $user['uid']]);

            $newPaid = max(0.0, (float)$inv['paid_amount'] - $amount);
            $newBalance = max(0.0, (float)$inv['total_amount'] - $newPaid);
            $newStatus = $newPaid <= 0 ? 'Refunded' : 'Partial';
            $pdo->prepare('UPDATE invoices SET paid_amount = ?, balance = ?, status = ? WHERE id = ?')->execute([$newPaid, $newBalance, $newStatus, $id]);

            log_audit($pdo, $user, 'REFUND_ISSUED', 'payments', $receiptNo, "Refunded $amount on {$inv['invoice_no']}");
            bump_sync_rev($pdo);
            json_response(['receipt_no' => $receiptNo, 'status' => $newStatus, 'paid_amount' => $newPaid, 'balance' => $newBalance]);
        }
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_adjustments(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'billing.view', 'billing.request_adjustment', 'billing.approve_adjustment', 'reports.reconciliation', 'audit.view');
        $rows = $pdo->query("
            SELECT a.*, i.invoice_no, i.total_amount, i.paid_amount, i.balance, p.mrn, p.full_name AS patient_name,
                   req.full_name AS requested_by_name, app.full_name AS approved_by_name
            FROM adjustment_requests a
            JOIN invoices i ON i.id = a.invoice_id
            JOIN patients p ON p.id = i.patient_id
            LEFT JOIN users req ON req.id = a.requested_by
            LEFT JOIN users app ON app.id = a.approved_by
            ORDER BY a.id DESC LIMIT 100
        ")->fetchAll();
        json_response($rows);
    }

    $body = read_json_body();

    if ($method === 'POST') {
        require_perm($user, 'billing.request_adjustment');
        $invoiceId = (int)($body['invoice_id'] ?? 0);
        $type = trim((string)($body['request_type'] ?? 'Discount'));
        $amount = (float)($body['amount'] ?? 0);
        $reason = trim((string)($body['reason'] ?? ''));
        if ($invoiceId <= 0 || $amount <= 0 || $reason === '' || !in_array($type, ['Discount', 'Refund'], true)) {
            json_response(['error' => 'Valid invoice, type (Discount/Refund), positive amount, and reason are required.'], 400);
        }
        $inv = $pdo->query("SELECT * FROM invoices WHERE id = $invoiceId")->fetch();
        if (!$inv) json_response(['error' => 'Invoice not found.'], 404);

        $stmt = $pdo->prepare('INSERT INTO adjustment_requests (invoice_id, request_type, amount, reason, requested_by) VALUES (?, ?, ?, ?, ?)');
        $stmt->execute([$invoiceId, $type, $amount, $reason, $user['uid']]);
        $newId = (int)$pdo->lastInsertId();
        log_audit($pdo, $user, 'ADJUSTMENT_REQUESTED', 'adjustment_requests', (string)$newId, "$type of $amount on {$inv['invoice_no']}: $reason");
        bump_sync_rev($pdo);
        json_response(['id' => $newId, 'status' => 'Pending'], 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        require_perm($user, 'billing.approve_adjustment');
        $req = $pdo->query("SELECT * FROM adjustment_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Adjustment request not found.'], 404);
        if ($req['status'] !== 'Pending') json_response(['error' => 'Request is already decided.'], 400);
        if ((int)$req['requested_by'] === (int)$user['uid']) {
            json_response(['error' => 'You cannot approve your own discount/refund request.'], 403);
        }

        $decision = trim((string)($body['status'] ?? 'Approved'));
        if (!in_array($decision, ['Approved', 'Rejected'], true)) {
            json_response(['error' => 'Decision must be Approved or Rejected.'], 400);
        }
        $notes = trim((string)($body['decision_notes'] ?? ''));

        $pdo->beginTransaction();
        try {
            $pdo->prepare('UPDATE adjustment_requests SET status = ?, approved_by = ?, decision_notes = ?, decided_at = ? WHERE id = ?')
                ->execute([$decision, $user['uid'], $notes, date('Y-m-d H:i:s'), $id]);

            if ($decision === 'Approved') {
                $inv = $pdo->query("SELECT * FROM invoices WHERE id = {$req['invoice_id']}")->fetch();
                if ($req['request_type'] === 'Discount') {
                    $newDiscount = (float)$inv['discount'] + (float)$req['amount'];
                    $newTotal = max(0.0, (float)$inv['subtotal'] - $newDiscount);
                    $newBalance = max(0.0, $newTotal - (float)$inv['paid_amount']);
                    $newStatus = $newBalance <= 0.01 ? 'Paid' : ((float)$inv['paid_amount'] > 0 ? 'Partial' : 'Unpaid');
                    $pdo->prepare('UPDATE invoices SET discount = ?, total_amount = ?, balance = ?, status = ? WHERE id = ?')
                        ->execute([$newDiscount, $newTotal, $newBalance, $newStatus, $inv['id']]);
                } else {
                    $refundAmt = min((float)$req['amount'], (float)$inv['paid_amount']);
                    if ($refundAmt > 0) {
                        $receiptNo = next_ref($pdo, 'RCP', 'payments');
                        $pdo->prepare('INSERT INTO payments (receipt_no, invoice_id, patient_id, amount, payment_method, tx_type, notes, received_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                            ->execute([$receiptNo, $inv['id'], $inv['patient_id'], -$refundAmt, 'Cash', 'Refund', "Approved refund: {$req['reason']}", $user['uid']]);
                        $newPaid = max(0.0, (float)$inv['paid_amount'] - $refundAmt);
                        $newBalance = max(0.0, (float)$inv['total_amount'] - $newPaid);
                        $newStatus = $newPaid <= 0 ? 'Refunded' : 'Partial';
                        $pdo->prepare('UPDATE invoices SET paid_amount = ?, balance = ?, status = ? WHERE id = ?')
                            ->execute([$newPaid, $newBalance, $newStatus, $inv['id']]);
                    }
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_response(['error' => $e->getMessage()], 400);
        }

        log_audit($pdo, $user, 'ADJUSTMENT_' . strtoupper($decision), 'adjustment_requests', (string)$id, "{$req['request_type']} {$req['amount']} ($decision)");
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'status' => $decision]);
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_receipt_reprint(PDO $pdo, int $paymentId, array $user): never
{
    require_perm($user, 'billing.collect_payment');
    $pm = $pdo->query("SELECT * FROM payments WHERE id = $paymentId")->fetch();
    if (!$pm) json_response(['error' => 'Payment receipt not found.'], 404);
    $pdo->prepare('UPDATE payments SET reprint_count = reprint_count + 1 WHERE id = ?')->execute([$paymentId]);
    $newCount = (int)$pdo->query("SELECT reprint_count FROM payments WHERE id = $paymentId")->fetchColumn();
    log_audit($pdo, $user, 'RECEIPT_REPRINTED', 'payments', $pm['receipt_no'], "Reprint #$newCount");
    bump_sync_rev($pdo);
    json_response(['receipt_no' => $pm['receipt_no'], 'reprint_count' => $newCount]);
}
