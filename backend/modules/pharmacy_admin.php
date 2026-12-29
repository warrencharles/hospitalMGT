<?php
declare(strict_types=1);

function handle_pharmacy(PDO $pdo, string $method, ?string $sub, ?int $id, array $user): never
{
    if ($sub === 'drugs') {
        if ($method === 'GET') {
            require_perm($user, 'pharmacy.view');
            $rows = $pdo->query("
                SELECT d.*, COALESCE((SELECT SUM(b.quantity) FROM drug_batches b WHERE b.drug_id = d.id AND b.expiry_date >= date('now')), 0) AS total_stock
                FROM drugs d ORDER BY d.name ASC
            ")->fetchAll();
            foreach ($rows as &$r) {
                $r['batches'] = $pdo->query("SELECT * FROM drug_batches WHERE drug_id = {$r['id']} AND quantity > 0 ORDER BY expiry_date ASC")->fetchAll();
            }
            json_response($rows);
        }
        require_perm($user, 'pharmacy.stock');
        $body = read_json_body();
        if ($method === 'POST') {
            $stmt = $pdo->prepare('INSERT INTO drugs (code, name, dosage_form, strength, unit_price, reorder_level) VALUES (?, ?, ?, ?, ?, ?)');
            $stmt->execute([
                trim((string)($body['code'] ?? 'DRG-' . rand(100, 999))),
                trim((string)($body['name'] ?? '')),
                trim((string)($body['dosage_form'] ?? 'Tablet')),
                trim((string)($body['strength'] ?? '')),
                (float)($body['unit_price'] ?? 0),
                (int)($body['reorder_level'] ?? 20),
            ]);
            bump_sync_rev($pdo);
            json_response(['ok' => true], 201);
        }
        if ($method === 'DELETE' && $id !== null) {
            $hasBatches = (int)$pdo->query("SELECT COUNT(*) FROM drug_batches WHERE drug_id = $id")->fetchColumn();
            $hasTx = (int)$pdo->query("SELECT COUNT(*) FROM stock_transactions WHERE drug_id = $id")->fetchColumn();
            $hasRx = (int)$pdo->query("SELECT COUNT(*) FROM prescription_items WHERE drug_id = $id")->fetchColumn();
            if ($hasBatches > 0 || $hasTx > 0 || $hasRx > 0) {
                json_response(['error' => 'Cannot delete drug: it already has stock batches, transactions, or prescriptions.'], 409);
            }
            $pdo->prepare('DELETE FROM drugs WHERE id = ?')->execute([$id]);
            log_audit($pdo, $user, 'DRUG_DELETED', 'drugs', (string)$id, 'Deleted unused drug from catalogue');
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }
    }

    if ($sub === 'stock-in' && $method === 'POST') {
        require_perm($user, 'pharmacy.stock');
        $body = read_json_body();
        $drugId = (int)($body['drug_id'] ?? 0);
        $qty = (int)($body['quantity'] ?? 0);
        $batchNo = trim((string)($body['batch_no'] ?? ''));
        $expiry = trim((string)($body['expiry_date'] ?? ''));
        if ($drugId <= 0 || $qty <= 0 || $batchNo === '' || $expiry === '') {
            json_response(['error' => 'Drug, positive quantity, batch number, and expiry date are required.'], 400);
        }
        $pdo->prepare('INSERT INTO drug_batches (drug_id, supplier_id, batch_no, expiry_date, quantity) VALUES (?, ?, ?, ?, ?)')->execute([
            $drugId,
            !empty($body['supplier_id']) ? (int)$body['supplier_id'] : null,
            $batchNo,
            $expiry,
            $qty,
        ]);
        $batchId = (int)$pdo->lastInsertId();
        $pdo->prepare('INSERT INTO stock_transactions (drug_id, batch_id, tx_type, qty, reference_no, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')->execute([
            $drugId, $batchId, 'STOCK_IN', $qty, $batchNo, trim((string)($body['notes'] ?? 'Stock received')), $user['uid'],
        ]);
        log_audit($pdo, $user, 'PHARMACY_STOCK_IN', 'drugs', (string)$drugId, "Batch $batchNo +$qty (exp $expiry)");
        bump_sync_rev($pdo);
        json_response(['ok' => true], 201);
    }

    if ($sub === 'stock-adjustments') {
        if ($method === 'GET') {
            require_perm($user, 'pharmacy.view', 'pharmacy.request_adjustment', 'pharmacy.approve_adjustment', 'audit.view');
            $rows = $pdo->query("
                SELECT s.*, d.name AS drug_name, b.batch_no, b.expiry_date,
                       req.full_name AS requested_by_name, app.full_name AS approved_by_name
                FROM stock_adjustment_requests s
                JOIN drugs d ON d.id = s.drug_id
                JOIN drug_batches b ON b.id = s.batch_id
                LEFT JOIN users req ON req.id = s.requested_by
                LEFT JOIN users app ON app.id = s.approved_by
                ORDER BY s.id DESC LIMIT 100
            ")->fetchAll();
            json_response($rows);
        }
        $body = read_json_body();
        if ($method === 'POST') {
            require_perm($user, 'pharmacy.request_adjustment');
            $batchId = (int)($body['batch_id'] ?? 0);
            $qtyDelta = (int)($body['qty_delta'] ?? 0);
            $reason = trim((string)($body['reason'] ?? ''));
            if ($batchId <= 0 || $qtyDelta === 0 || $reason === '') {
                json_response(['error' => 'Batch, non-zero quantity change, and reason are required.'], 400);
            }
            $batch = $pdo->query("SELECT * FROM drug_batches WHERE id = $batchId")->fetch();
            if (!$batch) json_response(['error' => 'Batch not found.'], 404);
            $pdo->prepare('INSERT INTO stock_adjustment_requests (drug_id, batch_id, qty_delta, reason, requested_by) VALUES (?, ?, ?, ?, ?)')
                ->execute([$batch['drug_id'], $batchId, $qtyDelta, $reason, $user['uid']]);
            $newId = (int)$pdo->lastInsertId();
            log_audit($pdo, $user, 'STOCK_ADJUSTMENT_REQUESTED', 'stock_adjustment_requests', (string)$newId, "Batch {$batch['batch_no']} delta $qtyDelta: $reason");
            bump_sync_rev($pdo);
            json_response(['id' => $newId, 'status' => 'Pending'], 201);
        }
        if ($method === 'PATCH' && $id !== null) {
            require_perm($user, 'pharmacy.approve_adjustment');
            $req = $pdo->query("SELECT * FROM stock_adjustment_requests WHERE id = $id")->fetch();
            if (!$req) json_response(['error' => 'Stock adjustment request not found.'], 404);
            if ($req['status'] !== 'Pending') json_response(['error' => 'Request already decided.'], 400);
            if ((int)$req['requested_by'] === (int)$user['uid']) {
                json_response(['error' => 'You cannot approve your own stock adjustment request.'], 403);
            }
            $decision = trim((string)($body['status'] ?? 'Approved'));
            if (!in_array($decision, ['Approved', 'Rejected'], true)) {
                json_response(['error' => 'Decision must be Approved or Rejected.'], 400);
            }
            $pdo->beginTransaction();
            try {
                $pdo->prepare('UPDATE stock_adjustment_requests SET status = ?, approved_by = ?, decision_notes = ?, decided_at = ? WHERE id = ?')
                    ->execute([$decision, $user['uid'], trim((string)($body['decision_notes'] ?? '')), date('Y-m-d H:i:s'), $id]);
                if ($decision === 'Approved') {
                    $batch = $pdo->query("SELECT * FROM drug_batches WHERE id = {$req['batch_id']}")->fetch();
                    $newQty = max(0, (int)$batch['quantity'] + (int)$req['qty_delta']);
                    $pdo->prepare('UPDATE drug_batches SET quantity = ? WHERE id = ?')->execute([$newQty, $req['batch_id']]);
                    $pdo->prepare('INSERT INTO stock_transactions (drug_id, batch_id, tx_type, qty, reference_no, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
                        ->execute([$req['drug_id'], $req['batch_id'], 'ADJUSTMENT', $req['qty_delta'], "ADJ-$id", $req['reason'], $user['uid']]);
                }
                $pdo->commit();
            } catch (Throwable $e) {
                $pdo->rollBack();
                json_response(['error' => $e->getMessage()], 400);
            }
            log_audit($pdo, $user, 'STOCK_ADJUSTMENT_' . strtoupper($decision), 'stock_adjustment_requests', (string)$id, "Delta {$req['qty_delta']} ($decision)");
            bump_sync_rev($pdo);
            json_response(['ok' => true, 'status' => $decision]);
        }
    }

    if ($sub === 'suppliers') {
        if ($method === 'GET') {
            require_perm($user, 'pharmacy.view');
            json_response($pdo->query('SELECT * FROM suppliers ORDER BY name ASC')->fetchAll());
        }
        if ($method === 'POST') {
            require_perm($user, 'pharmacy.stock');
            $b = read_json_body();
            $pdo->prepare('INSERT INTO suppliers (name, phone, email, address) VALUES (?, ?, ?, ?)')->execute([
                trim((string)($b['name'] ?? '')), trim((string)($b['phone'] ?? '')), trim((string)($b['email'] ?? '')), trim((string)($b['address'] ?? '')),
            ]);
            bump_sync_rev($pdo);
            json_response(['ok' => true], 201);
        }
        if ($method === 'DELETE' && $id !== null) {
            require_perm($user, 'pharmacy.stock');
            $hasBatches = (int)$pdo->query("SELECT COUNT(*) FROM drug_batches WHERE supplier_id = $id")->fetchColumn();
            if ($hasBatches > 0) {
                json_response(['error' => 'Cannot delete supplier: it is linked to existing drug batches.'], 409);
            }
            $pdo->prepare('DELETE FROM suppliers WHERE id = ?')->execute([$id]);
            log_audit($pdo, $user, 'SUPPLIER_DELETED', 'suppliers', (string)$id, 'Deleted unused supplier');
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }
    }

    if ($sub === 'prescriptions') {
        if ($method === 'GET') {
            require_perm($user, 'pharmacy.view');
            $rows = $pdo->query("SELECT pr.*, e.visit_no, p.mrn, p.full_name AS patient_name, u.full_name AS doctor_name, ci.total_amount AS charge_total, ci.paid_amount AS charge_paid, ci.balance AS charge_balance, ci.invoice_no AS charge_invoice, ci.service_authorized AS charge_authorized, e.payment_category AS visit_category, e.visit_type AS visit_kind FROM prescriptions pr LEFT JOIN invoices ci ON ci.id = pr.invoice_id JOIN encounters e ON e.id = pr.encounter_id JOIN patients p ON p.id = pr.patient_id LEFT JOIN users u ON u.id = pr.doctor_id ORDER BY pr.id DESC LIMIT 120")->fetchAll();
            foreach ($rows as &$r) {
                $r['items'] = $pdo->query("SELECT pi.*, d.unit_price FROM prescription_items pi LEFT JOIN drugs d ON d.id = pi.drug_id WHERE pi.prescription_id = {$r['id']}")->fetchAll();
            }
            json_response($rows);
        }

        if ($method === 'DELETE' && $id !== null) {
            require_perm($user, 'pharmacy.prescribe', 'pharmacy.stock');
            $rx = $pdo->query("SELECT * FROM prescriptions WHERE id = $id")->fetch();
            if (!$rx) json_response(['error' => 'Prescription not found.'], 404);
            if ($rx['status'] !== 'Pending') {
                json_response(['error' => "Cannot delete prescription in '{$rx['status']}' status."], 409);
            }
            cancel_unused_invoice($pdo, isset($rx['invoice_id']) ? (int)$rx['invoice_id'] : null, $user, "Deleted unused prescription {$rx['rx_no']}");
            $pdo->prepare('DELETE FROM prescription_items WHERE prescription_id = ?')->execute([$id]);
            $pdo->prepare('DELETE FROM prescriptions WHERE id = ?')->execute([$id]);
            log_audit($pdo, $user, 'PRESCRIPTION_DELETED', 'prescriptions', $rx['rx_no'], 'Deleted unused pending prescription');
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }

        $body = read_json_body();

        if ($method === 'POST') {
            require_perm($user, 'pharmacy.prescribe');
            $encounterId = (int)($body['encounter_id'] ?? 0);
            $items = $body['items'] ?? [];
            if ($encounterId <= 0 || !is_array($items) || count($items) === 0) {
                json_response(['error' => 'Visit and at least one prescribed medication are required.'], 400);
            }
            $enc = $pdo->query("SELECT * FROM encounters WHERE id = $encounterId")->fetch();
            if (!$enc) json_response(['error' => 'Visit not found.'], 404);

            // Group all medicines for this visit into a single Pending prescription & single combined invoice
            $existingRx = null;
            if (empty($body['force_new'])) {
                $stmtEx = $pdo->prepare("SELECT pr.*, ci.paid_amount FROM prescriptions pr LEFT JOIN invoices ci ON ci.id = pr.invoice_id WHERE pr.encounter_id = ? AND pr.status = 'Pending' ORDER BY pr.id DESC LIMIT 1");
                $stmtEx->execute([$encounterId]);
                $cand = $stmtEx->fetch();
                if ($cand) {
                    $existingRx = $cand;
                }
            }

            if ($existingRx) {
                $rxId = (int)$existingRx['id'];
                $rxNo = (string)$existingRx['rx_no'];
                if (!empty($body['notes'])) {
                    $mergedNotes = trim(($existingRx['notes'] ? $existingRx['notes'] . '; ' : '') . trim((string)$body['notes']));
                    $pdo->prepare('UPDATE prescriptions SET notes = ? WHERE id = ?')->execute([$mergedNotes, $rxId]);
                }
            } else {
                $rxNo = next_ref($pdo, 'RX', 'prescriptions');
                $pdo->prepare('INSERT INTO prescriptions (rx_no, encounter_id, patient_id, doctor_id, notes) VALUES (?, ?, ?, ?, ?)')->execute([
                    $rxNo, $encounterId, $enc['patient_id'], $user['uid'], trim((string)($body['notes'] ?? '')),
                ]);
                $rxId = (int)$pdo->lastInsertId();
            }

            $itStmt = $pdo->prepare('INSERT INTO prescription_items (prescription_id, drug_id, drug_name, dosage, route, frequency, duration_days, qty_prescribed, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
            $chargeItems = [];
            foreach ($items as $it) {
                $drugId = (int)($it['drug_id'] ?? 0);
                $drugName = trim((string)($it['drug_name'] ?? ''));
                $qty = max(1, (int)($it['qty_prescribed'] ?? 1));
                $drug = $drugId > 0 ? $pdo->query("SELECT name, unit_price FROM drugs WHERE id = $drugId")->fetch() : false;
                if ($drug && $drugName === '') {
                    $drugName = $drug['name'];
                }
                $itStmt->execute([
                    $rxId,
                    $drugId,
                    $drugName,
                    trim((string)($it['dosage'] ?? '')),
                    trim((string)($it['route'] ?? 'Oral')),
                    trim((string)($it['frequency'] ?? '')),
                    (int)($it['duration_days'] ?? 5),
                    $qty,
                    trim((string)($it['instructions'] ?? '')),
                ]);
                if ($drug) {
                    $chargeItems[] = ['service_id' => null, 'description' => $drug['name'], 'qty' => $qty, 'unit_price' => (float)$drug['unit_price']];
                }
            }

            if ($existingRx && !empty($existingRx['invoice_id']) && count($chargeItems) > 0) {
                $invId = (int)$existingRx['invoice_id'];
                $addSub = 0.0;
                $invIt = $pdo->prepare('INSERT INTO invoice_items (invoice_id, service_id, description, qty, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?)');
                foreach ($chargeItems as $ci) {
                    $lt = $ci['qty'] * $ci['unit_price'];
                    $addSub += $lt;
                    $invIt->execute([$invId, null, $ci['description'], $ci['qty'], $ci['unit_price'], $lt]);
                }
                $invRow = $pdo->query("SELECT subtotal, discount, paid_amount FROM invoices WHERE id = $invId")->fetch();
                $newSub = (float)$invRow['subtotal'] + $addSub;
                $newTotal = max(0.0, $newSub - (float)$invRow['discount']);
                $newBal = max(0.0, $newTotal - (float)$invRow['paid_amount']);
                $newStatus = $newBal <= 0.01 ? 'Paid' : ((float)$invRow['paid_amount'] > 0.01 ? 'Partial' : 'Unpaid');
                $pdo->prepare('UPDATE invoices SET subtotal = ?, total_amount = ?, balance = ?, status = ? WHERE id = ?')
                    ->execute([$newSub, $newTotal, $newBal, $newStatus, $invId]);
            } elseif (count($chargeItems) > 0) {
                $invId = create_charge_invoice($pdo, $user, $enc, $chargeItems);
                if ($invId) $pdo->prepare('UPDATE prescriptions SET invoice_id = ? WHERE id = ?')->execute([$invId, $rxId]);
            }

            log_audit($pdo, $user, $existingRx ? 'PRESCRIPTION_UPDATED' : 'PRESCRIPTION_CREATED', 'prescriptions', $rxNo, "Visit {$enc['visit_no']} (" . count($items) . ' item(s))');
            bump_sync_rev($pdo);
            json_response(['rx_no' => $rxNo, 'id' => $rxId], $existingRx ? 200 : 201);
        }

        if ($method === 'PATCH' && $id !== null && (($_GET['action'] ?? '') === 'remove_item')) {
            require_perm($user, 'pharmacy.prescribe');
            $b = read_json_body();
            $itemId = (int)($b['item_id'] ?? 0);
            $rx = $pdo->query("SELECT * FROM prescriptions WHERE id = $id")->fetch();
            $it = $pdo->query("SELECT * FROM prescription_items WHERE id = $itemId AND prescription_id = $id")->fetch();
            if (!$rx || !$it) json_response(['error' => 'Prescription item not found.'], 404);
            if ($rx['status'] !== 'Pending') json_response(['error' => 'Only prescriptions that have not been dispensed can be changed.'], 409);
            $count = (int)$pdo->query("SELECT COUNT(*) FROM prescription_items WHERE prescription_id = $id")->fetchColumn();
            if ($count <= 1) json_response(['error' => 'This is the only medicine. Cancel the whole prescription instead.'], 409);
            $pdo->prepare('DELETE FROM prescription_items WHERE id = ?')->execute([$itemId]);
            if (!empty($rx['invoice_id'])) {
                $invId = (int)$rx['invoice_id'];
                $line = $pdo->query("SELECT id, line_total FROM invoice_items WHERE invoice_id = $invId AND description = " . $pdo->quote($it['drug_name']) . ' LIMIT 1')->fetch();
                if ($line) {
                    $pdo->prepare('DELETE FROM invoice_items WHERE id = ?')->execute([$line['id']]);
                    $inv = $pdo->query("SELECT subtotal, discount, paid_amount FROM invoices WHERE id = $invId")->fetch();
                    $sub = max(0.0, (float)$inv['subtotal'] - (float)$line['line_total']);
                    $tot = max(0.0, $sub - (float)$inv['discount']);
                    $bal = max(0.0, $tot - (float)$inv['paid_amount']);
                    $st = $bal <= 0.01 ? 'Paid' : ((float)$inv['paid_amount'] > 0.01 ? 'Partial' : 'Unpaid');
                    $pdo->prepare('UPDATE invoices SET subtotal = ?, total_amount = ?, balance = ?, status = ? WHERE id = ?')->execute([$sub, $tot, $bal, $st, $invId]);
                }
            }
            log_audit($pdo, $user, 'PRESCRIPTION_ITEM_REMOVED', 'prescriptions', $rx['rx_no'], $it['drug_name']);
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }

        if ($method === 'PATCH' && $id !== null) {
            // Dispense using FEFO (supports Fully dispensed, Partially dispensed, Not dispensed)
            require_perm($user, 'pharmacy.dispense');
            $rx = $pdo->query("SELECT * FROM prescriptions WHERE id = $id")->fetch();
            if (!$rx) json_response(['error' => 'Prescription not found.'], 404);
            if ($rx['status'] === 'Dispensed' || $rx['status'] === 'Fully dispensed') {
                json_response(['error' => 'Prescription is already fully dispensed.'], 400);
            }

            $body = read_json_body();
            $dispenseStatus = trim((string)($body['status'] ?? 'Fully dispensed'));
            if ($dispenseStatus !== 'Not dispensed') {
                $pending = (int)$pdo->query("SELECT COUNT(*) FROM prescription_items WHERE prescription_id = $id AND sub_status = 'Pending'")->fetchColumn();
                if ($pending > 0) json_response(['error' => 'A medicine substitution is waiting for the prescriber. Resolve it before dispensing.'], 409);
                require_charge_cleared($pdo, isset($rx['invoice_id']) ? (int)$rx['invoice_id'] : null, (int)$rx['encounter_id']);
            }
            $remarks = trim((string)($body['pharmacist_remarks'] ?? ''));

            if ($dispenseStatus === 'Not dispensed') {
                $pdo->prepare("UPDATE prescriptions SET status = 'Not dispensed', pharmacist_remarks = ?, dispensed_by = ?, dispensed_at = ? WHERE id = ?")
                    ->execute([$remarks, $user['uid'], date('Y-m-d H:i:s'), $id]);
                log_audit($pdo, $user, 'PRESCRIPTION_NOT_DISPENSED', 'prescriptions', $rx['rx_no'], $remarks);
                bump_sync_rev($pdo);
                json_response(['ok' => true, 'status' => 'Not dispensed']);
            }

            $items = $pdo->query("SELECT * FROM prescription_items WHERE prescription_id = $id")->fetchAll();
            $pdo->beginTransaction();
            try {
                foreach ($items as $item) {
                    $remaining = (int)$item['qty_prescribed'] - (int)$item['qty_dispensed'];
                    if (isset($body['qty_override']) && (int)$body['qty_override'] > 0 && count($items) === 1) {
                        $remaining = min($remaining, (int)$body['qty_override']);
                    }
                    if ($remaining <= 0) continue;
                    $batches = $pdo->query("SELECT * FROM drug_batches WHERE drug_id = {$item['drug_id']} AND quantity > 0 AND expiry_date >= date('now') ORDER BY expiry_date ASC")->fetchAll();
                    $avail = array_sum(array_column($batches, 'quantity'));
                    if ($avail < $remaining) {
                        throw new RuntimeException("Insufficient non-expired stock for {$item['drug_name']} (need $remaining, have $avail).");
                    }
                    $takenTotal = 0;
                    foreach ($batches as $b) {
                        if ($remaining <= 0) break;
                        $take = min($remaining, (int)$b['quantity']);
                        $pdo->prepare('UPDATE drug_batches SET quantity = quantity - ? WHERE id = ?')->execute([$take, $b['id']]);
                        $pdo->prepare('INSERT INTO stock_transactions (drug_id, batch_id, tx_type, qty, reference_no, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')->execute([
                            $item['drug_id'], $b['id'], 'DISPENSE_FEFO', -$take, $rx['rx_no'], "FEFO batch {$b['batch_no']}", $user['uid'],
                        ]);
                        $remaining -= $take;
                        $takenTotal += $take;
                    }
                    $pdo->prepare('UPDATE prescription_items SET qty_dispensed = qty_dispensed + ? WHERE id = ?')->execute([$takenTotal, $item['id']]);
                }
                $pdo->prepare('UPDATE prescriptions SET status = ?, pharmacist_remarks = ?, dispensed_by = ?, dispensed_at = ? WHERE id = ?')
                    ->execute([$dispenseStatus, $remarks, $user['uid'], date('Y-m-d H:i:s'), $id]);
                $pdo->commit();
            } catch (Throwable $e) {
                $pdo->rollBack();
                json_response(['error' => $e->getMessage()], 400);
            }

            log_audit($pdo, $user, 'PRESCRIPTION_DISPENSED_FEFO', 'prescriptions', $rx['rx_no'], "$dispenseStatus via FEFO");
            bump_sync_rev($pdo);
            json_response(['ok' => true, 'status' => $dispenseStatus]);
        }
    }

    json_response(['error' => 'Pharmacy endpoint not found.'], 404);
}

function handle_reports(PDO $pdo, array $user): never
{
    require_perm($user, 'reports.operational', 'reports.clinical', 'reports.financial', 'billing.personal_report');
    $from = trim((string)($_GET['from'] ?? date('Y-m-01')));
    $to = trim((string)($_GET['to'] ?? date('Y-m-d')));

    $dailyRev = [];
    $cashierSummary = [];
    $outstanding = [];

    if (has_perm($user, 'reports.financial') || has_perm($user, 'reports.reconciliation')) {
        $stmt = $pdo->prepare("SELECT date(created_at) AS day, payment_method, SUM(amount) AS total FROM payments WHERE date(created_at) BETWEEN ? AND ? GROUP BY day, payment_method ORDER BY day DESC");
        $stmt->execute([$from, $to]);
        $dailyRev = $stmt->fetchAll();

        $cStmt = $pdo->prepare("SELECT COALESCE(u.full_name, 'System') AS cashier_name, pm.payment_method, COUNT(*) AS tx_count, SUM(pm.amount) AS total FROM payments pm LEFT JOIN users u ON u.id = pm.received_by WHERE date(pm.created_at) BETWEEN ? AND ? GROUP BY pm.received_by, pm.payment_method ORDER BY cashier_name ASC");
        $cStmt->execute([$from, $to]);
        $cashierSummary = $cStmt->fetchAll();

        $outstanding = $pdo->query("SELECT i.invoice_no, p.mrn, p.full_name AS patient_name, i.total_amount, i.paid_amount, i.balance FROM invoices i JOIN patients p ON p.id = i.patient_id WHERE i.balance > 0 ORDER BY i.id DESC LIMIT 50")->fetchAll();
    } elseif (has_perm($user, 'billing.personal_report')) {
        $cStmt = $pdo->prepare("SELECT date(created_at) AS day, payment_method, COUNT(*) AS tx_count, SUM(amount) AS total FROM payments WHERE received_by = ? AND date(created_at) BETWEEN ? AND ? GROUP BY day, payment_method ORDER BY day DESC");
        $cStmt->execute([$user['uid'], $from, $to]);
        $dailyRev = $cStmt->fetchAll();
    }

    $visitsByDept = [];
    $drugConsumption = [];
    if (has_perm($user, 'reports.operational')) {
        $vStmt = $pdo->prepare("SELECT department, status, COUNT(*) AS total FROM encounters WHERE date(created_at) BETWEEN ? AND ? GROUP BY department, status");
        $vStmt->execute([$from, $to]);
        $visitsByDept = $vStmt->fetchAll();

        $dStmt = $pdo->prepare("SELECT d.name, SUM(ABS(st.qty)) AS total_dispensed FROM stock_transactions st JOIN drugs d ON d.id = st.drug_id WHERE st.tx_type = 'DISPENSE_FEFO' AND date(st.created_at) BETWEEN ? AND ? GROUP BY d.id ORDER BY total_dispensed DESC");
        $dStmt->execute([$from, $to]);
        $drugConsumption = $dStmt->fetchAll();
    }

    $labSummary = [];
    $radSummary = [];
    if (has_perm($user, 'reports.clinical')) {
        $lStmt = $pdo->prepare("SELECT status, COUNT(*) AS total, SUM(is_critical) AS critical_count FROM lab_requests WHERE date(created_at) BETWEEN ? AND ? GROUP BY status");
        $lStmt->execute([$from, $to]);
        $labSummary = $lStmt->fetchAll();

        $rStmt = $pdo->prepare("SELECT status, COUNT(*) AS total FROM imaging_requests WHERE date(created_at) BETWEEN ? AND ? GROUP BY status");
        $rStmt->execute([$from, $to]);
        $radSummary = $rStmt->fetchAll();
    }

    json_response([
        'range' => ['from' => $from, 'to' => $to],
        'revenue' => $dailyRev,
        'cashier_reconciliation' => $cashierSummary,
        'outstanding_balances' => $outstanding,
        'visits' => $visitsByDept,
        'lab' => $labSummary,
        'radiology' => $radSummary,
        'pharmacy_consumption' => $drugConsumption,
    ]);
}

function ensure_alert_dismissals_table(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS alert_dismissals (
            user_id INTEGER NOT NULL,
            alert_key TEXT NOT NULL,
            dismissed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            PRIMARY KEY (user_id, alert_key)
        )
    ");
}

function handle_notifications(PDO $pdo, array $user): never
{
    ensure_alert_dismissals_table($pdo);
    $alerts = [];

    if (has_perm($user, 'alerts.stock')) {
        $lowStock = $pdo->query("
            SELECT d.name, d.reorder_level, COALESCE((SELECT SUM(b.quantity) FROM drug_batches b WHERE b.drug_id = d.id AND b.expiry_date >= date('now')), 0) AS stock
            FROM drugs d
            WHERE stock <= d.reorder_level
        ")->fetchAll();
        foreach ($lowStock as $ls) {
            $alerts[] = ['type' => 'warning', 'category' => 'Low Stock', 'message' => "{$ls['name']} is low on stock ({$ls['stock']} left, reorder at {$ls['reorder_level']})."];
        }
        $expiring = $pdo->query("SELECT d.name, b.batch_no, b.expiry_date, b.quantity FROM drug_batches b JOIN drugs d ON d.id = b.drug_id WHERE b.quantity > 0 AND b.expiry_date <= date('now', '+30 days') ORDER BY b.expiry_date ASC")->fetchAll();
        foreach ($expiring as $ex) {
            $alerts[] = ['type' => 'danger', 'category' => 'Expiry Alert', 'message' => "{$ex['name']} (Batch {$ex['batch_no']}, Qty {$ex['quantity']}) expires on {$ex['expiry_date']}."];
        }
    }

    if (has_perm($user, 'alerts.critical')) {
        $criticalLabs = $pdo->query("SELECT l.id, l.request_no, l.test_name, l.result_value, p.full_name, p.mrn FROM lab_requests l JOIN patients p ON p.id = l.patient_id WHERE l.is_critical = 1 AND l.ack_at IS NULL AND l.status != 'Completed' ORDER BY l.id DESC LIMIT 10")->fetchAll();
        foreach ($criticalLabs as $cl) {
            $alerts[] = [
                'type' => 'danger',
                'category' => 'Critical Lab',
                'message' => "{$cl['request_no']}: {$cl['test_name']} for {$cl['full_name']} ({$cl['mrn']}) = {$cl['result_value']}.",
                'ref_type' => 'lab',
                'ref_id' => (int)$cl['id'],
                'resolvable' => true,
            ];
        }
    }

    if (has_perm($user, 'alerts.imaging')) {
        $criticalRads = $pdo->query("SELECT r.id, r.request_no, r.exam_name, p.full_name, p.mrn FROM imaging_requests r JOIN patients p ON p.id = r.patient_id WHERE r.is_critical = 1 AND r.ack_at IS NULL AND r.status != 'Completed' ORDER BY r.id DESC LIMIT 10")->fetchAll();
        foreach ($criticalRads as $cr) {
            $alerts[] = [
                'type' => 'danger',
                'category' => 'Critical Imaging',
                'message' => "{$cr['request_no']}: {$cr['exam_name']} for {$cr['full_name']} ({$cr['mrn']}) has a critical finding.",
                'ref_type' => 'radiology',
                'ref_id' => (int)$cr['id'],
                'resolvable' => true,
            ];
        }
    }

    if (has_perm($user, 'alerts.system')) {
        $now = time();
        $locked = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE locked_until > $now")->fetchColumn();
        if ($locked > 0) $alerts[] = ['type' => 'warning', 'category' => 'Locked Accounts', 'message' => "$locked account(s) are locked after failed sign-ins."];

        $dStmt = $pdo->prepare("SELECT dismissed_at FROM alert_dismissals WHERE user_id = ? AND alert_key = 'failed_signins'");
        $dStmt->execute([$user['uid']]);
        $since = $dStmt->fetchColumn() ?: date('Y-m-d H:i:s', time() - 86400);
        $fStmt = $pdo->prepare("SELECT COUNT(*) FROM login_history WHERE success = 0 AND created_at > ? AND created_at >= datetime('now','localtime','-1 day')");
        $fStmt->execute([$since]);
        $failed = (int)$fStmt->fetchColumn();
        if ($failed > 5) {
            $alerts[] = [
                'type' => 'danger',
                'category' => 'Failed Sign-ins',
                'message' => "$failed failed sign-ins since last review.",
                'alert_key' => 'failed_signins',
                'resolvable' => true,
            ];
        }
        $last = list_backup_files()[0]['created_at'] ?? null;
        if (!$last || time() - strtotime($last) > 36 * 3600) $alerts[] = ['type' => 'danger', 'category' => 'Backup Overdue', 'message' => $last ? "Last backup was $last." : 'No backup has been made yet.'];
    }

    if (has_perm($user, 'alerts.emergency')) {
        $now = time();
        $em = $pdo->query("SELECT e.reason, e.expires_at, e.created_at, u.full_name FROM emergency_access_logs e JOIN users u ON u.id = e.user_id WHERE e.expires_at > $now ORDER BY e.id DESC LIMIT 5")->fetchAll();
        foreach ($em as $x) {
            $alerts[] = ['type' => 'danger', 'category' => 'Emergency Access', 'message' => "{$x['full_name']} has emergency access active right now ({$x['created_at']}): " . $x['reason']];
        }
    }

    $pending = approvals_pending_counts($pdo, $user);
    $total = array_sum($pending);
    if ($total > 0) $alerts[] = ['type' => 'warning', 'category' => 'Approvals', 'message' => "$total request(s) awaiting your approval."];

    foreach (unread_message_alerts($pdo, $user) as $m) {
        $m['resolvable'] = true;
        $alerts[] = $m;
    }
    json_response($alerts);
}

function handle_notification_resolve(PDO $pdo, array $user): never
{
    ensure_alert_dismissals_table($pdo);
    $body = read_json_body();
    $category = trim((string)($body['category'] ?? ''));
    $refType = trim((string)($body['ref_type'] ?? ''));
    $refId = (int)($body['ref_id'] ?? 0);
    $alertKey = trim((string)($body['alert_key'] ?? ''));
    $now = date('Y-m-d H:i:s');

    if ($category === 'New message' && $refType !== '' && $refId > 0) {
        $stmt = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM order_comments WHERE ref_type = ? AND ref_id = ?');
        $stmt->execute([$refType, $refId]);
        $maxId = (int)$stmt->fetchColumn();
        if ($maxId > 0) {
            $pdo->prepare('INSERT INTO thread_reads (user_id, ref_type, ref_id, last_id) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, ref_type, ref_id) DO UPDATE SET last_id = MAX(last_id, excluded.last_id)')
                ->execute([$user['uid'], $refType, $refId, $maxId]);
        }
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($category === 'Critical Lab' && $refId > 0) {
        require_perm($user, 'alerts.critical', 'consultation.write', 'lab.process');
        $pdo->prepare('UPDATE lab_requests SET ack_by = ?, ack_at = ? WHERE id = ?')->execute([$user['uid'], $now, $refId]);
        log_audit($pdo, $user, 'CRITICAL_LAB_ACKNOWLEDGED', 'lab_requests', (string)$refId, 'Alert marked solved');
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($category === 'Critical Imaging' && $refId > 0) {
        require_perm($user, 'alerts.imaging', 'consultation.write', 'radiology.process');
        $pdo->prepare('UPDATE imaging_requests SET ack_by = ?, ack_at = ? WHERE id = ?')->execute([$user['uid'], $now, $refId]);
        log_audit($pdo, $user, 'CRITICAL_RAD_ACKNOWLEDGED', 'imaging_requests', (string)$refId, 'Alert marked solved');
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($alertKey !== '') {
        $pdo->prepare('INSERT INTO alert_dismissals (user_id, alert_key, dismissed_at) VALUES (?, ?, ?) ON CONFLICT(user_id, alert_key) DO UPDATE SET dismissed_at = excluded.dismissed_at')
            ->execute([$user['uid'], $alertKey, $now]);
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    json_response(['error' => 'This alert resolves automatically when the underlying issue is fixed.'], 400);
}

function handle_admin_users(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'DELETE' && $id !== null) {
        require_perm($user, 'users.delete_unused');
        if ($id === (int)$user['uid']) json_response(['error' => 'You cannot delete your own account.'], 409);
        $u = $pdo->query("SELECT id, username FROM users WHERE id = $id")->fetch();
        if (!$u) json_response(['error' => 'User not found.'], 404);
        $logins = (int)$pdo->query("SELECT COUNT(*) FROM login_history WHERE user_id = $id AND success = 1")->fetchColumn();
        $audit = (int)$pdo->query("SELECT COUNT(*) FROM audit_logs WHERE user_id = $id AND action NOT IN ('USER_CREATED')")->fetchColumn();
        if ($logins > 0 || $audit > 0) json_response(['error' => 'This account has been used and must be kept for the audit trail. Suspend it instead.'], 409);
        foreach (['user_roles', 'user_permissions', 'user_sessions'] as $t) {
            try { $pdo->prepare("DELETE FROM $t WHERE user_id = ?")->execute([$id]); } catch (Throwable $e) {}
        }
        $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$id]);
        log_audit($pdo, $user, 'USER_DELETED_UNUSED', 'users', (string)$id, "{$u['username']} deleted (never used)");
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($method === 'GET' && isset($_GET['doctors_only'])) {
        json_response($pdo->query("SELECT id, full_name, department FROM users WHERE role = 'doctor' AND is_active = 1 ORDER BY full_name ASC")->fetchAll());
    }
    require_perm($user, 'admin.users');

    if ($method === 'GET') {
        $users = $pdo->query('SELECT id, username, full_name, role, department, is_active, created_at FROM users ORDER BY id ASC')->fetchAll();
        foreach ($users as &$u) {
            $rStmt = $pdo->prepare('SELECT role FROM user_roles WHERE user_id = ?');
            $rStmt->execute([$u['id']]);
            $roles = array_column($rStmt->fetchAll(), 'role');
            $u['roles'] = !empty($roles) ? $roles : [$u['role']];
            $pStmt = $pdo->prepare('SELECT id, permission, expires_at, reason FROM user_permissions WHERE user_id = ? ORDER BY id DESC');
            $pStmt->execute([$u['id']]);
            $u['extra_permissions'] = $pStmt->fetchAll();
        }
        json_response($users);
    }

    $body = read_json_body();
    if ($method === 'POST') {
        $username = trim((string)($body['username'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $fullName = trim((string)($body['full_name'] ?? ''));
        $roles = isset($body['roles']) && is_array($body['roles']) && count($body['roles']) > 0
            ? array_values(array_unique(array_map('strval', $body['roles'])))
            : [trim((string)($body['role'] ?? 'receptionist'))];
        $primaryRole = $roles[0];
        if ($username === '' || $password === '' || $fullName === '') {
            json_response(['error' => 'Username, password, and full name are required.'], 400);
        }
        $stmt = $pdo->prepare('INSERT INTO users (username, password_hash, full_name, role, department) VALUES (?, ?, ?, ?, ?)');
        $stmt->execute([$username, password_hash($password, PASSWORD_DEFAULT), $fullName, $primaryRole, trim((string)($body['department'] ?? ''))]);
        $newId = (int)$pdo->lastInsertId();
        $rStmt = $pdo->prepare('INSERT OR IGNORE INTO user_roles (user_id, role, assigned_by) VALUES (?, ?, ?)');
        foreach ($roles as $r) {
            $rStmt->execute([$newId, $r, $user['uid']]);
        }
        log_audit($pdo, $user, 'USER_CREATED', 'users', (string)$newId, "$username roles=[" . implode(',', $roles) . "]");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT id, username, full_name, role, department, is_active, created_at FROM users WHERE id = $newId")->fetch(), 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        // Security restriction: Users cannot assign themselves additional permissions or modify own roles/status
        if ((int)$user['uid'] === $id) {
            json_response(['error' => 'Security policy: users cannot modify their own roles, permissions, or account status.'], 403);
        }
        $target = $pdo->query("SELECT * FROM users WHERE id = $id")->fetch();
        if (!$target) json_response(['error' => 'User not found.'], 404);
        $isActive = isset($body['is_active']) ? (int)(bool)$body['is_active'] : (int)$target['is_active'];
        $dept = trim((string)($body['department'] ?? $target['department']));

        $roles = null;
        if (isset($body['roles']) && is_array($body['roles']) && count($body['roles']) > 0) {
            $roles = array_values(array_unique(array_map('strval', $body['roles'])));
            $primaryRole = $roles[0];
        } else {
            $primaryRole = trim((string)($body['role'] ?? $target['role']));
        }

        $pdo->prepare('UPDATE users SET role = ?, department = ?, is_active = ? WHERE id = ?')->execute([$primaryRole, $dept, $isActive, $id]);
        if ($roles !== null) {
            $pdo->prepare('DELETE FROM user_roles WHERE user_id = ?')->execute([$id]);
            $rStmt = $pdo->prepare('INSERT OR IGNORE INTO user_roles (user_id, role, assigned_by) VALUES (?, ?, ?)');
            foreach ($roles as $r) {
                $rStmt->execute([$id, $r, $user['uid']]);
            }
        }
        if ($isActive === 0) {
            $pdo->prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?')->execute([$id]);
        }
        if (!empty($body['grant_permission'])) {
            $perm = trim((string)$body['grant_permission']);
            $exp = trim((string)($body['expires_at'] ?? ''));
            $reason = trim((string)($body['reason'] ?? 'Authorized grant'));
            $pdo->prepare('INSERT INTO user_permissions (user_id, permission, expires_at, granted_by, reason) VALUES (?, ?, ?, ?, ?)')
                ->execute([$id, $perm, $exp !== '' ? $exp : null, $user['uid'], $reason]);
        }
        if (!empty($body['revoke_permission_id'])) {
            $pdo->prepare('DELETE FROM user_permissions WHERE id = ? AND user_id = ?')
                ->execute([(int)$body['revoke_permission_id'], $id]);
        }
        if (!empty($body['password'])) {
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash((string)$body['password'], PASSWORD_DEFAULT), $id]);
        }
        log_audit($pdo, $user, 'USER_UPDATED', 'users', (string)$id, "{$target['username']} active=$isActive role=$primaryRole");
        bump_sync_rev($pdo);
        json_response($pdo->query("SELECT id, username, full_name, role, department, is_active, created_at FROM users WHERE id = $id")->fetch());
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_access_requests(PDO $pdo, string $method, ?int $id, array $user): never
{
    if ($method === 'GET') {
        require_perm($user, 'admin.users', 'admin.suspend_request', 'audit.view');
        $rows = $pdo->query("
            SELECT ar.*, tu.username AS target_username, tu.full_name AS target_name,
                   req.full_name AS requested_by_name, app.full_name AS approved_by_name
            FROM access_requests ar
            JOIN users tu ON tu.id = ar.target_user_id
            LEFT JOIN users req ON req.id = ar.requested_by
            LEFT JOIN users app ON app.id = ar.approved_by
            ORDER BY ar.id DESC LIMIT 100
        ")->fetchAll();
        json_response($rows);
    }

    $body = read_json_body();
    if ($method === 'POST') {
        require_perm($user, 'admin.suspend_request', 'admin.users');
        $targetId = (int)($body['target_user_id'] ?? 0);
        $type = trim((string)($body['request_type'] ?? 'Suspend Account'));
        $details = trim((string)($body['details'] ?? ''));
        if ($targetId <= 0 || $details === '') json_response(['error' => 'Target user and details are required.'], 400);
        $pdo->prepare('INSERT INTO access_requests (target_user_id, request_type, details, requested_by) VALUES (?, ?, ?, ?)')
            ->execute([$targetId, $type, $details, $user['uid']]);
        $newId = (int)$pdo->lastInsertId();
        log_audit($pdo, $user, 'ACCESS_REQUEST_CREATED', 'access_requests', (string)$newId, "$type for user #$targetId: $details");
        bump_sync_rev($pdo);
        json_response(['id' => $newId, 'status' => 'Pending'], 201);
    }

    if ($method === 'PATCH' && $id !== null) {
        require_perm($user, 'admin.access_approve', 'admin.users');
        $req = $pdo->query("SELECT * FROM access_requests WHERE id = $id")->fetch();
        if (!$req) json_response(['error' => 'Access request not found.'], 404);
        if ((int)$req['requested_by'] === (int)$user['uid']) {
            json_response(['error' => 'Independent administrator approval is required.'], 403);
        }
        $decision = trim((string)($body['status'] ?? 'Approved'));
        $pdo->prepare('UPDATE access_requests SET status = ?, approved_by = ?, decided_at = ? WHERE id = ?')
            ->execute([$decision, $user['uid'], date('Y-m-d H:i:s'), $id]);
        if ($decision === 'Approved' && $req['request_type'] === 'Suspend Account') {
            $pdo->prepare('UPDATE users SET is_active = 0 WHERE id = ?')->execute([$req['target_user_id']]);
            $pdo->prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?')->execute([$req['target_user_id']]);
        }
        log_audit($pdo, $user, 'ACCESS_REQUEST_' . strtoupper($decision), 'access_requests', (string)$id, "{$req['request_type']} ($decision)");
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'status' => $decision]);
    }

    json_response(['error' => 'Method not allowed.'], 405);
}

function handle_settings(PDO $pdo, string $method, array $user): never
{
    if ($method === 'GET') {
        $rows = $pdo->query('SELECT k, v FROM system_settings')->fetchAll();
        $out = [];
        foreach ($rows as $r) $out[$r['k']] = $r['v'];
        json_response($out);
    }
    require_perm($user, 'admin.settings', 'admin.departments');
    if ($method === 'PUT') {
        $body = read_json_body();
        $stmt = $pdo->prepare('INSERT INTO system_settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
        foreach ($body as $k => $v) {
            $stmt->execute([(string)$k, (string)$v]);
        }
        log_audit($pdo, $user, 'SETTINGS_UPDATED', 'system_settings', '', 'Updated clinic configuration');
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }
    json_response(['error' => 'Method not allowed.'], 405);
}
