<?php
declare(strict_types=1);

function handle_nursing(PDO $pdo, string $method, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'nursing.view');
        $encounterId = isset($_GET['encounter_id']) ? (int)$_GET['encounter_id'] : 0;
        if ($encounterId > 0) {
            $stmt = $pdo->prepare('SELECT n.*, u.full_name AS nurse_name FROM nursing_assessments n LEFT JOIN users u ON u.id = n.recorded_by WHERE n.encounter_id = ? ORDER BY n.id DESC');
            $stmt->execute([$encounterId]);
            json_response($stmt->fetchAll());
        }
        $rows = $pdo->query("SELECT n.*, e.visit_no, p.mrn, p.full_name AS patient_name, u.full_name AS nurse_name FROM nursing_assessments n JOIN encounters e ON e.id = n.encounter_id JOIN patients p ON p.id = n.patient_id LEFT JOIN users u ON u.id = n.recorded_by ORDER BY n.id DESC LIMIT 100")->fetchAll();
        json_response($rows);
    }

    if ($method === 'POST') {
        require_perm($user, 'nursing.record');
        $body = read_json_body();
        $encounterId = (int)($body['encounter_id'] ?? 0);
        if ($encounterId <= 0) json_response(['error' => 'Valid visit/encounter is required.'], 400);

        $enc = $pdo->query("SELECT * FROM encounters WHERE id = $encounterId")->fetch();
        if (!$enc) json_response(['error' => 'Visit/encounter not found.'], 404);

        $weight = isset($body['weight_kg']) && $body['weight_kg'] !== '' ? (float)$body['weight_kg'] : null;
        $height = isset($body['height_cm']) && $body['height_cm'] !== '' ? (float)$body['height_cm'] : null;
        $bmi = ($weight && $height && $height > 0) ? round($weight / (($height / 100) * ($height / 100)), 2) : null;

        if (array_key_exists('allergies', $body)) {
            $pdo->prepare('UPDATE patients SET allergies = ? WHERE id = ?')->execute([trim((string)$body['allergies']), $enc['patient_id']]);
            log_audit($pdo, $user, 'ALLERGIES_RECORDED', 'patients', (string)$enc['patient_id'], 'Allergies updated during nursing assessment');
        }

        $extraVitals = isset($body['extra_vitals']) && is_array($body['extra_vitals']) ? json_encode($body['extra_vitals']) : '[]';

        $stmt = $pdo->prepare('INSERT INTO nursing_assessments (encounter_id, patient_id, bp_systolic, bp_diastolic, pulse_rate, respiratory_rate, temperature, spo2, weight_kg, height_cm, bmi, pain_score, triage_category, initial_assessment, nursing_notes, extra_vitals, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $encounterId,
            $enc['patient_id'],
            !empty($body['bp_systolic']) ? (int)$body['bp_systolic'] : null,
            !empty($body['bp_diastolic']) ? (int)$body['bp_diastolic'] : null,
            !empty($body['pulse_rate']) ? (int)$body['pulse_rate'] : null,
            !empty($body['respiratory_rate']) ? (int)$body['respiratory_rate'] : null,
            isset($body['temperature']) && $body['temperature'] !== '' ? (float)$body['temperature'] : null,
            !empty($body['spo2']) ? (int)$body['spo2'] : null,
            $weight,
            $height,
            $bmi,
            isset($body['pain_score']) ? (int)$body['pain_score'] : 0,
            trim((string)($body['triage_category'] ?? 'Standard')),
            trim((string)($body['initial_assessment'] ?? '')),
            trim((string)($body['nursing_notes'] ?? '')),
            $extraVitals,
            $user['uid'],
        ]);

        if (!empty($body['refer_to_doctor'])) {
            $pdo->prepare("UPDATE encounters SET status = 'Waiting Doctor' WHERE id = ?")->execute([$encounterId]);
        } else {
            $pdo->prepare("UPDATE encounters SET status = 'Triage' WHERE id = ? AND status = 'Registered'")->execute([$encounterId]);
        }

        log_audit($pdo, $user, 'NURSING_VITALS_RECORDED', 'nursing_assessments', (string)$encounterId, "Visit {$enc['visit_no']} BMI=$bmi Triage={$body['triage_category']}");
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'bmi' => $bmi], 201);
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_consultations(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'consultation.view');
        $encounterId = isset($_GET['encounter_id']) ? (int)$_GET['encounter_id'] : 0;
        if ($encounterId > 0) {
            $stmt = $pdo->prepare('SELECT c.*, u.full_name AS doctor_name FROM consultations c LEFT JOIN users u ON u.id = c.doctor_id WHERE c.encounter_id = ? ORDER BY c.id DESC');
            $stmt->execute([$encounterId]);
            json_response($stmt->fetchAll());
        }
        $rows = $pdo->query("SELECT c.*, e.visit_no, p.mrn, p.full_name AS patient_name, u.full_name AS doctor_name FROM consultations c JOIN encounters e ON e.id = c.encounter_id JOIN patients p ON p.id = c.patient_id LEFT JOIN users u ON u.id = c.doctor_id ORDER BY c.id DESC LIMIT 100")->fetchAll();
        json_response($rows);
    }

    if ($method === 'POST') {
        require_perm($user, 'consultation.write');
        $body = read_json_body();
        $encounterId = (int)($body['encounter_id'] ?? 0);
        if ($encounterId <= 0) json_response(['error' => 'Valid visit/encounter is required.'], 400);

        $enc = $pdo->query("SELECT * FROM encounters WHERE id = $encounterId")->fetch();
        if (!$enc) json_response(['error' => 'Visit/encounter not found.'], 404);

        $complete = !empty($body['complete_consultation']);
        $amendReason = trim((string)($body['amendment_reason'] ?? ''));
        $existingCompleted = $pdo->query("SELECT id FROM consultations WHERE encounter_id = $encounterId AND status = 'Completed'")->fetch();
        if ($existingCompleted && $amendReason === '') {
            json_response(['error' => 'A signed/completed consultation already exists for this visit. Provide an amendment reason to record a clinical amendment.'], 400);
        }

        $status = $complete ? 'Completed' : 'In Progress';
        $completedAt = $complete ? date('Y-m-d H:i:s') : null;

        $stmt = $pdo->prepare('INSERT INTO consultations (encounter_id, patient_id, doctor_id, chief_complaint, hpi, past_medical_history, family_history, drug_history, physical_exam, systemic_exam, diagnosis, secondary_diagnosis, icd10_code, treatment_plan, clinical_notes, follow_up_date, referral_notes, certificate_type, certificate_notes, amendment_reason, status, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $encounterId,
            $enc['patient_id'],
            $user['uid'],
            trim((string)($body['chief_complaint'] ?? '')),
            trim((string)($body['hpi'] ?? '')),
            trim((string)($body['past_medical_history'] ?? '')),
            trim((string)($body['family_history'] ?? '')),
            trim((string)($body['drug_history'] ?? '')),
            trim((string)($body['physical_exam'] ?? '')),
            trim((string)($body['systemic_exam'] ?? '')),
            trim((string)($body['diagnosis'] ?? '')),
            trim((string)($body['secondary_diagnosis'] ?? '')),
            trim((string)($body['icd10_code'] ?? '')),
            trim((string)($body['treatment_plan'] ?? '')),
            trim((string)($body['clinical_notes'] ?? '')),
            trim((string)($body['follow_up_date'] ?? '')),
            trim((string)($body['referral_notes'] ?? '')),
            trim((string)($body['certificate_type'] ?? '')),
            trim((string)($body['certificate_notes'] ?? '')),
            $amendReason,
            $status,
            $completedAt,
        ]);

        if ($complete) {
            $pdo->prepare("UPDATE encounters SET status = 'Completed', completed_at = ? WHERE id = ?")->execute([date('Y-m-d H:i:s'), $encounterId]);
        } else {
            $pdo->prepare("UPDATE encounters SET status = 'In Consultation', doctor_id = COALESCE(doctor_id, ?) WHERE id = ?")->execute([$user['uid'], $encounterId]);
        }

        $auditAction = $existingCompleted ? 'CONSULTATION_AMENDED' : 'CONSULTATION_SAVED';
        log_audit($pdo, $user, $auditAction, 'consultations', (string)$encounterId, $amendReason ? "Amended: $amendReason" : "Visit {$enc['visit_no']} ($status)");
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'status' => $status], 201);
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_lab(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'lab.view');
        $status = trim((string)($_GET['status'] ?? ''));
        $sql = "SELECT l.*, e.visit_no, p.mrn, p.full_name AS patient_name, u.full_name AS requested_by_name,
                       ci.balance AS charge_balance, ci.invoice_no AS charge_invoice, ci.service_authorized AS charge_authorized, e.payment_category AS visit_category, e.visit_type AS visit_kind
                FROM lab_requests l
                LEFT JOIN invoices ci ON ci.id = l.invoice_id
                JOIN encounters e ON e.id = l.encounter_id
                JOIN patients p ON p.id = l.patient_id
                LEFT JOIN users u ON u.id = l.requested_by
                WHERE 1=1";
        $params = [];
        if ($status !== '') {
            $sql .= ' AND l.status = ?';
            $params[] = $status;
        }
        $sql .= ' ORDER BY l.id DESC LIMIT 150';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        $isLabTech = has_perm($user, 'lab.process');
        foreach ($rows as &$row) {
            $row['is_final'] = in_array($row['status'], ['Verified', 'Completed'], true);
            if (!$row['is_final'] && !$isLabTech) {
                $row['result_value'] = $row['result_value'] ? 'Pending Verification' : '';
            }
        }
        json_response($rows);
    }

    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'lab.request', 'admin.departments');
        $req = $pdo->query("SELECT * FROM lab_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Lab request not found.'], 404);
        if (!in_array($req['status'], ['Requested', 'Cancelled'], true)) {
            json_response(['error' => "Cannot delete lab request in '{$req['status']}' status. Only uncollected Requested orders can be deleted."], 409);
        }
        cancel_unused_invoice($pdo, isset($req['invoice_id']) ? (int)$req['invoice_id'] : null, $user, "Deleted unused lab request {$req['request_no']}");
        $pdo->prepare('DELETE FROM lab_requests WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'LAB_REQUEST_DELETED', 'lab_requests', $req['request_no'], "Deleted unused lab order {$req['test_name']}");
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    $body = read_json_body();

    if ($method === 'POST') {
        require_perm($user, 'lab.request');
        $encounterId = (int)($body['encounter_id'] ?? 0);
        $serviceId = !empty($body['service_id']) ? (int)$body['service_id'] : null;
        $testName = trim((string)($body['test_name'] ?? ''));
        $unit = trim((string)($body['unit'] ?? ''));
        $refRange = trim((string)($body['reference_range'] ?? ''));

        if ($serviceId && $testName === '') {
            $svc = $pdo->query("SELECT * FROM services WHERE id = $serviceId")->fetch();
            if ($svc) {
                $testName = $svc['name'];
                $unit = $svc['unit'];
                $refRange = $svc['reference_range'];
            }
        }
        if ($encounterId <= 0 || $testName === '') json_response(['error' => 'Visit and lab test are required.'], 400);

        $enc = $pdo->query("SELECT * FROM encounters WHERE id = $encounterId")->fetch();
        if (!$enc) json_response(['error' => 'Visit not found.'], 404);

        $reqNo = next_ref($pdo, 'LAB', 'lab_requests');
        $stmt = $pdo->prepare('INSERT INTO lab_requests (request_no, encounter_id, patient_id, service_id, test_name, priority, clinical_notes, unit, reference_range, requested_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $reqNo,
            $encounterId,
            $enc['patient_id'],
            $serviceId,
            $testName,
            trim((string)($body['priority'] ?? 'Routine')),
            trim((string)($body['clinical_notes'] ?? '')),
            $unit,
            $refRange,
            $user['uid'],
        ]);
        $newId = (int)$pdo->lastInsertId();
        $invId = create_charge_invoice($pdo, $user, $enc, [service_charge($pdo, (int)$serviceId, $testName)]);
        if ($invId) $pdo->prepare('UPDATE lab_requests SET invoice_id = ? WHERE id = ?')->execute([$invId, $newId]);
        log_audit($pdo, $user, 'LAB_REQUESTED', 'lab_requests', $reqNo, "$testName for visit {$enc['visit_no']}");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT * FROM lab_requests WHERE id = $newId")->fetch(), 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        $req = $pdo->query("SELECT * FROM lab_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Lab request not found.'], 404);

        $docAction = trim((string)($body['doctor_action'] ?? ''));
        if ($docAction !== '') {
            require_perm($user, 'consultation.write');
            $note = trim((string)($body['note'] ?? ''));
            $now = date('Y-m-d H:i:s');
            if ($docAction === 'expedite') {
                $pdo->prepare('UPDATE lab_requests SET is_urgent_ping = 1, reminder_note = ?, reminded_at = ? WHERE id = ?')
                    ->execute([$note !== '' ? $note : 'Doctor requested urgent update', $now, $id]);
                log_audit($pdo, $user, 'LAB_EXPEDITED', 'lab_requests', $req['request_no'], $note ?: 'Doctor requested urgent update');
            } elseif ($docAction === 'accept' || $docAction === 'accept_and_close') {
                if (!in_array($req['status'], ['Verified', 'Completed'], true)) {
                    json_response(['error' => 'Only verified results can be accepted by the doctor.'], 400);
                }
                $pdo->prepare("UPDATE lab_requests SET status = 'Completed', doctor_review_status = 'Accepted', doctor_review_notes = ?, doctor_reviewed_by = ?, doctor_reviewed_at = ?, is_urgent_ping = 0, ack_by = COALESCE(ack_by, ?), ack_at = COALESCE(ack_at, ?) WHERE id = ?")
                    ->execute([$note, $user['uid'], $now, $user['uid'], $now, $id]);
                if ($docAction === 'accept_and_close') {
                    $pdo->prepare("UPDATE encounters SET status = 'Completed', completed_at = COALESCE(completed_at, ?) WHERE id = ?")->execute([$now, $req['encounter_id']]);
                    $pdo->prepare("UPDATE consultations SET status = 'Completed', completed_at = COALESCE(completed_at, ?) WHERE encounter_id = ? AND status != 'Completed'")->execute([$now, $req['encounter_id']]);
                    log_audit($pdo, $user, 'CASE_CLOSED_AFTER_LAB', 'encounters', (string)$req['encounter_id'], "Accepted {$req['request_no']} and closed visit");
                } else {
                    log_audit($pdo, $user, 'LAB_RESULT_ACCEPTED', 'lab_requests', $req['request_no'], $note ?: 'Accepted by doctor');
                }
            } elseif ($docAction === 'request_repeat') {
                if ($note === '') json_response(['error' => 'Provide a reason for requesting a repeat test.'], 400);
                $pdo->prepare("UPDATE lab_requests SET status = 'Repeat Requested', doctor_review_status = 'Repeat Requested', doctor_review_notes = ?, doctor_reviewed_by = ?, doctor_reviewed_at = ?, is_urgent_ping = 1 WHERE id = ?")
                    ->execute([$note, $user['uid'], $now, $id]);
                log_audit($pdo, $user, 'LAB_REPEAT_REQUESTED', 'lab_requests', $req['request_no'], $note);
            } else {
                json_response(['error' => 'Unknown doctor action.'], 400);
            }
            bump_sync_rev($pdo);
            json_response($pdo->query("SELECT * FROM lab_requests WHERE id = $id")->fetch());
        }

        require_perm($user, 'lab.process');

        if (trim((string)($body['status'] ?? $req['status'])) !== $req['status'] && !in_array((string)($body['status'] ?? ''), ['Cancelled'], true)) {
            require_charge_cleared($pdo, isset($req['invoice_id']) ? (int)$req['invoice_id'] : null, (int)$req['encounter_id']);
        }
        $amendReason = trim((string)($body['amendment_reason'] ?? ''));
        if (in_array($req['status'], ['Verified', 'Completed'], true)) {
            require_perm($user, 'lab.amend');
            if ($amendReason === '') {
                json_response(['error' => 'Verified lab results cannot be modified silently. Provide an amendment reason.'], 400);
            }
        }

        $status = trim((string)($body['status'] ?? $req['status']));
        if (in_array($status, ['Completed', 'Repeat Requested'], true) && $status !== $req['status']) {
            json_response(['error' => 'Only the doctor can accept or send back lab results.'], 403);
        }
        if ($req['status'] === 'Completed' && $status === 'Completed') {
            // an amended result must be reviewed by the doctor again
            $status = 'Verified';
            $pdo->prepare("UPDATE lab_requests SET doctor_review_status = 'Amended - review again' WHERE id = ?")->execute([$id]);
        }
        $verifiedBy = $status === 'Verified' ? $user['uid'] : $req['verified_by'];
        $verifiedAt = $status === 'Verified' ? date('Y-m-d H:i:s') : $req['verified_at'];

        $stmt = $pdo->prepare('UPDATE lab_requests SET specimen_type = ?, specimen_id = ?, collected_at = ?, received_at = ?, sample_condition = ?, test_method = ?, equipment_used = ?, status = ?, result_value = ?, unit = ?, reference_range = ?, abnormal_flag = ?, lab_remarks = ?, is_critical = ?, notified_doctor = ?, rejection_reason = ?, amendment_reason = ?, verified_by = ?, verified_at = ?, is_urgent_ping = 0 WHERE id = ?');
        $stmt->execute([
            trim((string)($body['specimen_type'] ?? $req['specimen_type'])),
            trim((string)($body['specimen_id'] ?? $req['specimen_id'])),
            trim((string)($body['collected_at'] ?? $req['collected_at'] ?? '')),
            trim((string)($body['received_at'] ?? $req['received_at'] ?? '')),
            trim((string)($body['sample_condition'] ?? $req['sample_condition'] ?? 'Good')),
            trim((string)($body['test_method'] ?? $req['test_method'] ?? '')),
            trim((string)($body['equipment_used'] ?? $req['equipment_used'] ?? '')),
            $status,
            trim((string)($body['result_value'] ?? $req['result_value'])),
            trim((string)($body['unit'] ?? $req['unit'])),
            trim((string)($body['reference_range'] ?? $req['reference_range'])),
            trim((string)($body['abnormal_flag'] ?? $req['abnormal_flag'] ?? 'Normal')),
            trim((string)($body['lab_remarks'] ?? $req['lab_remarks'] ?? '')),
            isset($body['is_critical']) ? (int)(bool)$body['is_critical'] : (int)$req['is_critical'],
            trim((string)($body['notified_doctor'] ?? $req['notified_doctor'] ?? '')),
            trim((string)($body['rejection_reason'] ?? $req['rejection_reason'])),
            $amendReason !== '' ? $amendReason : ($req['amendment_reason'] ?? ''),
            $verifiedBy,
            $verifiedAt,
            $id,
        ]);
        $auditAction = $req['status'] === 'Verified' ? 'LAB_RESULT_AMENDED' : 'LAB_UPDATED';
        log_audit($pdo, $user, $auditAction, 'lab_requests', $req['request_no'], $amendReason !== '' ? "Amended: $amendReason" : "Status -> $status");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT * FROM lab_requests WHERE id = $id")->fetch());
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_radiology(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'radiology.view');
        $rows = $pdo->query("SELECT r.*, e.visit_no, p.mrn, p.full_name AS patient_name, u.full_name AS requested_by_name, ci.balance AS charge_balance, ci.invoice_no AS charge_invoice, ci.service_authorized AS charge_authorized, e.payment_category AS visit_category, e.visit_type AS visit_kind FROM imaging_requests r LEFT JOIN invoices ci ON ci.id = r.invoice_id JOIN encounters e ON e.id = r.encounter_id JOIN patients p ON p.id = r.patient_id LEFT JOIN users u ON u.id = r.requested_by ORDER BY r.id DESC LIMIT 150")->fetchAll();
        $isRad = has_perm($user, 'radiology.process');
        foreach ($rows as &$row) {
            $row['is_final'] = in_array($row['status'], ['Verified', 'Completed'], true);
            if (!$row['is_final'] && !$isRad) {
                $row['findings'] = $row['findings'] ? 'Pending Verification' : '';
                $row['impression'] = $row['impression'] ? 'Pending Verification' : '';
            }
        }
        json_response($rows);
    }

    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'radiology.request', 'admin.departments');
        $req = $pdo->query("SELECT * FROM imaging_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Imaging request not found.'], 404);
        if (!in_array($req['status'], ['Requested', 'Cancelled'], true)) {
            json_response(['error' => "Cannot delete imaging request in '{$req['status']}' status. Only unscheduled Requested orders can be deleted."], 409);
        }
        cancel_unused_invoice($pdo, isset($req['invoice_id']) ? (int)$req['invoice_id'] : null, $user, "Deleted unused radiology request {$req['request_no']}");
        $pdo->prepare('DELETE FROM imaging_requests WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'RADIOLOGY_REQUEST_DELETED', 'imaging_requests', $req['request_no'], "Deleted unused imaging order {$req['exam_name']}");
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($method === 'POST' && $id !== null && isset($_FILES['image'])) {
        // Upload radiology image attachment
        require_perm($user, 'radiology.process');
        $req = $pdo->query("SELECT * FROM imaging_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Imaging request not found.'], 404);

        $uploadDir = __DIR__ . '/../uploads/radiology';
        if (!is_dir($uploadDir)) mkdir($uploadDir, 0775, true);

        $ext = strtolower(pathinfo((string)$_FILES['image']['name'], PATHINFO_EXTENSION));
        if (!in_array($ext, ['png', 'jpg', 'jpeg', 'webp', 'pdf'], true)) {
            json_response(['error' => 'Unsupported image format. Allowed: png, jpg, jpeg, webp, pdf.'], 400);
        }
        $fileName = $req['request_no'] . '_' . time() . '.' . $ext;
        $dest = $uploadDir . DIRECTORY_SEPARATOR . $fileName;
        if (!move_uploaded_file($_FILES['image']['tmp_name'], $dest)) {
            json_response(['error' => 'Failed to save uploaded image.'], 500);
        }
        $relPath = '/api/radiology-file/' . $fileName;
        $pdo->prepare('UPDATE imaging_requests SET image_path = ? WHERE id = ?')->execute([$relPath, $id]);
        log_audit($pdo, $user, 'RADIOLOGY_IMAGE_UPLOADED', 'imaging_requests', $req['request_no'], $fileName);
        bump_sync_rev($pdo);
        json_response(['image_path' => $relPath]);
    }

    $body = read_json_body();

    if ($method === 'POST') {
        require_perm($user, 'radiology.request');
        $encounterId = (int)($body['encounter_id'] ?? 0);
        $serviceId = !empty($body['service_id']) ? (int)$body['service_id'] : null;
        $examName = trim((string)($body['exam_name'] ?? ''));
        if ($serviceId && $examName === '') {
            $svc = $pdo->query("SELECT * FROM services WHERE id = $serviceId")->fetch();
            if ($svc) $examName = $svc['name'];
        }
        if ($encounterId <= 0 || $examName === '') json_response(['error' => 'Visit and imaging exam are required.'], 400);

        $enc = $pdo->query("SELECT * FROM encounters WHERE id = $encounterId")->fetch();
        if (!$enc) json_response(['error' => 'Visit not found.'], 404);

        $reqNo = next_ref($pdo, 'RAD', 'imaging_requests');
        $stmt = $pdo->prepare('INSERT INTO imaging_requests (request_no, encounter_id, patient_id, service_id, exam_name, modality, scheduled_at, clinical_notes, requested_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $reqNo,
            $encounterId,
            $enc['patient_id'],
            $serviceId,
            $examName,
            trim((string)($body['modality'] ?? 'X-Ray')),
            trim((string)($body['scheduled_at'] ?? '')),
            trim((string)($body['clinical_notes'] ?? '')),
            $user['uid'],
        ]);
        $newId = (int)$pdo->lastInsertId();
        $invId = create_charge_invoice($pdo, $user, $enc, [service_charge($pdo, (int)$serviceId, $examName)]);
        if ($invId) $pdo->prepare('UPDATE imaging_requests SET invoice_id = ? WHERE id = ?')->execute([$invId, $newId]);
        log_audit($pdo, $user, 'RADIOLOGY_REQUESTED', 'imaging_requests', $reqNo, "$examName for {$enc['visit_no']}");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT * FROM imaging_requests WHERE id = $newId")->fetch(), 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        $req = $pdo->query("SELECT * FROM imaging_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Imaging request not found.'], 404);

        $docAction = trim((string)($body['doctor_action'] ?? ''));
        if ($docAction !== '') {
            require_perm($user, 'consultation.write');
            $note = trim((string)($body['note'] ?? ''));
            $now = date('Y-m-d H:i:s');
            if ($docAction === 'expedite') {
                $pdo->prepare('UPDATE imaging_requests SET is_urgent_ping = 1, reminder_note = ?, reminded_at = ? WHERE id = ?')
                    ->execute([$note !== '' ? $note : 'Doctor requested urgent update', $now, $id]);
                log_audit($pdo, $user, 'RADIOLOGY_EXPEDITED', 'imaging_requests', $req['request_no'], $note ?: 'Doctor requested urgent update');
            } elseif ($docAction === 'accept' || $docAction === 'accept_and_close') {
                if (!in_array($req['status'], ['Verified', 'Completed'], true)) {
                    json_response(['error' => 'Only verified reports can be accepted by the doctor.'], 400);
                }
                $pdo->prepare("UPDATE imaging_requests SET status = 'Completed', doctor_review_status = 'Accepted', doctor_review_notes = ?, doctor_reviewed_by = ?, doctor_reviewed_at = ?, is_urgent_ping = 0, ack_by = COALESCE(ack_by, ?), ack_at = COALESCE(ack_at, ?) WHERE id = ?")
                    ->execute([$note, $user['uid'], $now, $user['uid'], $now, $id]);
                if ($docAction === 'accept_and_close') {
                    $pdo->prepare("UPDATE encounters SET status = 'Completed', completed_at = COALESCE(completed_at, ?) WHERE id = ?")->execute([$now, $req['encounter_id']]);
                    $pdo->prepare("UPDATE consultations SET status = 'Completed', completed_at = COALESCE(completed_at, ?) WHERE encounter_id = ? AND status != 'Completed'")->execute([$now, $req['encounter_id']]);
                    log_audit($pdo, $user, 'CASE_CLOSED_AFTER_RADIOLOGY', 'encounters', (string)$req['encounter_id'], "Accepted {$req['request_no']} and closed visit");
                } else {
                    log_audit($pdo, $user, 'RADIOLOGY_REPORT_ACCEPTED', 'imaging_requests', $req['request_no'], $note ?: 'Accepted by doctor');
                }
            } elseif ($docAction === 'request_repeat') {
                if ($note === '') json_response(['error' => 'Provide a reason for requesting a repeat examination.'], 400);
                $pdo->prepare("UPDATE imaging_requests SET status = 'Repeat Requested', doctor_review_status = 'Repeat Requested', doctor_review_notes = ?, doctor_reviewed_by = ?, doctor_reviewed_at = ?, is_urgent_ping = 1 WHERE id = ?")
                    ->execute([$note, $user['uid'], $now, $id]);
                log_audit($pdo, $user, 'RADIOLOGY_REPEAT_REQUESTED', 'imaging_requests', $req['request_no'], $note);
            } else {
                json_response(['error' => 'Unknown doctor action.'], 400);
            }
            bump_sync_rev($pdo);
            json_response($pdo->query("SELECT * FROM imaging_requests WHERE id = $id")->fetch());
        }

        require_perm($user, 'radiology.process');

        if (trim((string)($body['status'] ?? $req['status'])) !== $req['status'] && !in_array((string)($body['status'] ?? ''), ['Cancelled'], true)) {
            require_charge_cleared($pdo, isset($req['invoice_id']) ? (int)$req['invoice_id'] : null, (int)$req['encounter_id']);
        }
        $amendReason = trim((string)($body['amendment_reason'] ?? ''));
        if (in_array($req['status'], ['Verified', 'Completed'], true)) {
            require_perm($user, 'radiology.amend');
            if ($amendReason === '') {
                json_response(['error' => 'Verified radiology reports cannot be modified silently. Provide an amendment reason.'], 400);
            }
        }

        $status = trim((string)($body['status'] ?? $req['status']));
        if (in_array($status, ['Completed', 'Repeat Requested'], true) && $status !== $req['status']) {
            json_response(['error' => 'Only the doctor can accept or send back radiology reports.'], 403);
        }
        if ($req['status'] === 'Completed' && $status === 'Completed') {
            // an amended result must be reviewed by the doctor again
            $status = 'Verified';
            $pdo->prepare("UPDATE imaging_requests SET doctor_review_status = 'Amended - review again' WHERE id = ?")->execute([$id]);
        }
        $verifiedBy = $status === 'Verified' ? $user['uid'] : $req['verified_by'];
        $verifiedAt = $status === 'Verified' ? date('Y-m-d H:i:s') : $req['verified_at'];

        $stmt = $pdo->prepare('UPDATE imaging_requests SET scheduled_at = ?, room = ?, radiographer = ?, pregnancy_screen = ?, technique = ?, status = ?, findings = ?, impression = ?, report_text = ?, is_critical = ?, amendment_reason = ?, verified_by = ?, verified_at = ?, is_urgent_ping = 0 WHERE id = ?');
        $stmt->execute([
            trim((string)($body['scheduled_at'] ?? $req['scheduled_at'])),
            trim((string)($body['room'] ?? $req['room'] ?? '')),
            trim((string)($body['radiographer'] ?? $req['radiographer'] ?? '')),
            trim((string)($body['pregnancy_screen'] ?? $req['pregnancy_screen'] ?? 'N/A')),
            trim((string)($body['technique'] ?? $req['technique'] ?? '')),
            $status,
            trim((string)($body['findings'] ?? $req['findings'])),
            trim((string)($body['impression'] ?? $req['impression'] ?? '')),
            trim((string)($body['report_text'] ?? $req['report_text'])),
            isset($body['is_critical']) ? (int)(bool)$body['is_critical'] : (int)($req['is_critical'] ?? 0),
            $amendReason !== '' ? $amendReason : ($req['amendment_reason'] ?? ''),
            $verifiedBy,
            $verifiedAt,
            $id,
        ]);
        $auditAction = $req['status'] === 'Verified' ? 'RADIOLOGY_REPORT_AMENDED' : 'RADIOLOGY_UPDATED';
        log_audit($pdo, $user, $auditAction, 'imaging_requests', $req['request_no'], $amendReason !== '' ? "Amended: $amendReason" : "Status -> $status");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT * FROM imaging_requests WHERE id = $id")->fetch());
    }

    json_response(['error' => 'Method not allowed.'], 405);
}
