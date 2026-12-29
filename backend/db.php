<?php
declare(strict_types=1);

function get_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $dataDir = __DIR__ . DIRECTORY_SEPARATOR . 'data';
    if (!is_dir($dataDir)) {
        mkdir($dataDir, 0775, true);
    }

    $dbPath = $dataDir . DIRECTORY_SEPARATOR . 'hospital.db';
    $isNew = !file_exists($dbPath);

    $pdo = new PDO('sqlite:' . $dbPath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT => 15,
    ]);
    // Several staff and background checks use the database at once: wait for a busy lock instead of failing,
    // and let readers and one writer work together (WAL).
    $pdo->exec('PRAGMA busy_timeout = 15000');
    try {
        $pdo->exec('PRAGMA journal_mode = WAL');
    } catch (Throwable $e) {
        // fall back to the default journal on file systems that cannot do WAL
    }
    $pdo->exec('PRAGMA synchronous = NORMAL');

    // Check if this is an older v1 demo DB without the full HMIS encounters table
    if (!$isNew) {
        $hasEncounters = (int)$pdo->query("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='encounters'")->fetchColumn();
        if ($hasEncounters === 0) {
            $pdo = null;
            @rename($dbPath, $dataDir . DIRECTORY_SEPARATOR . 'hospital.v1.bak.' . date('YmdHis') . '.db');
            $isNew = true;
            $pdo = new PDO('sqlite:' . $dbPath, null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ]);
        }
    }

    $pdo->exec('PRAGMA journal_mode = WAL;');
    $pdo->exec('PRAGMA busy_timeout = 5000;');
    $pdo->exec('PRAGMA foreign_keys = ON;');

    init_schema($pdo);
    migrate_schema($pdo);
    if ($isNew) {
        seed_demo_data($pdo);
    }

    return $pdo;
}

function add_column_if_missing(PDO $pdo, string $table, string $column, string $definition): void
{
    $cols = $pdo->query("PRAGMA table_info($table)")->fetchAll();
    foreach ($cols as $c) {
        if (strcasecmp((string)$c['name'], $column) === 0) {
            return;
        }
    }
    $pdo->exec("ALTER TABLE $table ADD COLUMN $column $definition");
}

function migrate_schema(PDO $pdo): void
{
    // Patient extended demographics, insurance, classification, referral, and Active/Inactive status
    $patientCols = [
        'first_name' => "TEXT DEFAULT ''",
        'middle_name' => "TEXT DEFAULT ''",
        'last_name' => "TEXT DEFAULT ''",
        'marital_status' => "TEXT DEFAULT ''",
        'nationality' => "TEXT DEFAULT 'Tanzanian'",
        'alt_phone' => "TEXT DEFAULT ''",
        'email' => "TEXT DEFAULT ''",
        'region' => "TEXT DEFAULT ''",
        'district' => "TEXT DEFAULT ''",
        'ward' => "TEXT DEFAULT ''",
        'street' => "TEXT DEFAULT ''",
        'next_of_kin_address' => "TEXT DEFAULT ''",
        'insurance_principal' => "TEXT DEFAULT ''",
        'insurance_expiry' => "TEXT DEFAULT ''",
        'insurance_verified' => "TEXT DEFAULT 'Pending'",
        'chronic_conditions' => "TEXT DEFAULT ''",
        'medical_alerts' => "TEXT DEFAULT ''",
        'classification' => "TEXT DEFAULT 'Adult'",
        'disability_status' => "TEXT DEFAULT 'None'",
        'referral_type' => "TEXT DEFAULT 'Walk-in'",
        'referring_facility' => "TEXT DEFAULT ''",
        'status' => "TEXT NOT NULL DEFAULT 'Inactive'",
    ];
    foreach ($patientCols as $col => $def) {
        add_column_if_missing($pdo, 'patients', $col, $def);
    }

    // Encounter approval gate (Pending Payment / Approved)
    add_column_if_missing($pdo, 'encounters', 'approval_status', "TEXT NOT NULL DEFAULT 'Pending Approval'");

    // Nursing custom extra vitals JSON
    add_column_if_missing($pdo, 'nursing_assessments', 'extra_vitals', "TEXT DEFAULT '[]'");

    // Doctor consultation extended clinical fields (PMH, FH, DH, Systemic exam, ICD-10, certificates)
    $consultCols = [
        'past_medical_history' => "TEXT DEFAULT ''",
        'family_history' => "TEXT DEFAULT ''",
        'drug_history' => "TEXT DEFAULT ''",
        'systemic_exam' => "TEXT DEFAULT ''",
        'secondary_diagnosis' => "TEXT DEFAULT ''",
        'icd10_code' => "TEXT DEFAULT ''",
        'certificate_type' => "TEXT DEFAULT ''",
        'certificate_notes' => "TEXT DEFAULT ''",
    ];
    foreach ($consultCols as $col => $def) {
        add_column_if_missing($pdo, 'consultations', $col, $def);
    }

    // Lab extended processing fields
    $labCols = [
        'collected_at' => "TEXT DEFAULT ''",
        'received_at' => "TEXT DEFAULT ''",
        'sample_condition' => "TEXT DEFAULT 'Good'",
        'test_method' => "TEXT DEFAULT ''",
        'equipment_used' => "TEXT DEFAULT ''",
        'abnormal_flag' => "TEXT DEFAULT 'Normal'",
        'lab_remarks' => "TEXT DEFAULT ''",
        'notified_doctor' => "TEXT DEFAULT ''",
    ];
    foreach ($labCols as $col => $def) {
        add_column_if_missing($pdo, 'lab_requests', $col, $def);
    }

    // Radiology extended fields
    $radCols = [
        'room' => "TEXT DEFAULT ''",
        'radiographer' => "TEXT DEFAULT ''",
        'pregnancy_screen' => "TEXT DEFAULT 'N/A'",
        'technique' => "TEXT DEFAULT ''",
        'impression' => "TEXT DEFAULT ''",
        'is_critical' => "INTEGER NOT NULL DEFAULT 0",
    ];
    foreach ($radCols as $col => $def) {
        add_column_if_missing($pdo, 'imaging_requests', $col, $def);
    }

    // Pharmacy dispensing partial/remarks
    add_column_if_missing($pdo, 'prescriptions', 'pharmacist_remarks', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'prescription_items', 'route', "TEXT DEFAULT 'Oral'");

    // Amendment tracking, receipt reprints, adjustment requests, and auditor findings
    add_column_if_missing($pdo, 'lab_requests', 'amendment_reason', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'imaging_requests', 'amendment_reason', "TEXT DEFAULT ''");
    add_column_if_missing($pdo, 'payments', 'reprint_count', "INTEGER NOT NULL DEFAULT 0");
    add_column_if_missing($pdo, 'consultations', 'amendment_reason', "TEXT DEFAULT ''");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS adjustment_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            invoice_id INTEGER NOT NULL,
            request_type TEXT NOT NULL,
            amount REAL NOT NULL,
            reason TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Pending',
            requested_by INTEGER NOT NULL,
            approved_by INTEGER DEFAULT NULL,
            decision_notes TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            decided_at TEXT DEFAULT NULL,
            FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_findings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            auditor_id INTEGER NOT NULL,
            auditor_name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'General',
            severity TEXT NOT NULL DEFAULT 'Low',
            finding TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS user_roles (
            user_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            assigned_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            PRIMARY KEY (user_id, role),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            permission TEXT NOT NULL,
            expires_at TEXT DEFAULT NULL,
            granted_by INTEGER DEFAULT NULL,
            reason TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_sessions (
            session_id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            ip_address TEXT DEFAULT '',
            last_activity INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            revoked INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS stock_adjustment_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            drug_id INTEGER NOT NULL,
            batch_id INTEGER NOT NULL,
            qty_delta INTEGER NOT NULL,
            reason TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Pending',
            requested_by INTEGER NOT NULL,
            approved_by INTEGER DEFAULT NULL,
            decision_notes TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            decided_at TEXT DEFAULT NULL,
            FOREIGN KEY (drug_id) REFERENCES drugs(id) ON DELETE CASCADE,
            FOREIGN KEY (batch_id) REFERENCES drug_batches(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS access_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            target_user_id INTEGER NOT NULL,
            request_type TEXT NOT NULL,
            details TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Pending',
            requested_by INTEGER NOT NULL,
            approved_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            decided_at TEXT DEFAULT NULL,
            FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS emergency_access_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            reason TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        -- Database-level immutability for audit evidence (blocks UPDATE/DELETE by any user)
        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
        BEFORE UPDATE ON audit_logs
        BEGIN
            SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be modified.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
        BEFORE DELETE ON audit_logs
        BEGIN
            SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be deleted.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_audit_findings_no_update
        BEFORE UPDATE ON audit_findings
        BEGIN
            SELECT RAISE(ABORT, 'Audit findings are immutable and cannot be modified.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_audit_findings_no_delete
        BEFORE DELETE ON audit_findings
        BEGIN
            SELECT RAISE(ABORT, 'Audit findings are immutable and cannot be deleted.');
        END;
    ");

    // Backfill user_roles for any existing users
    $pdo->exec("INSERT OR IGNORE INTO user_roles (user_id, role) SELECT id, role FROM users");
}

function init_schema(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS system_settings (
            k TEXT PRIMARY KEY,
            v TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS meta (
            k TEXT PRIMARY KEY,
            v INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'receptionist',
            department TEXT DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS departments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            code TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS patients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mrn TEXT NOT NULL UNIQUE,
            full_name TEXT NOT NULL,
            dob TEXT DEFAULT '',
            gender TEXT DEFAULT 'Other',
            phone TEXT DEFAULT '',
            national_id TEXT DEFAULT '',
            address TEXT DEFAULT '',
            blood_group TEXT DEFAULT '',
            payment_category TEXT NOT NULL DEFAULT 'Cash',
            insurance_provider TEXT DEFAULT '',
            insurance_number TEXT DEFAULT '',
            next_of_kin_name TEXT DEFAULT '',
            next_of_kin_phone TEXT DEFAULT '',
            next_of_kin_relation TEXT DEFAULT '',
            allergies TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS encounters (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            visit_no TEXT NOT NULL UNIQUE,
            patient_id INTEGER NOT NULL,
            department TEXT NOT NULL DEFAULT 'General Outpatient',
            doctor_id INTEGER DEFAULT NULL,
            visit_type TEXT NOT NULL DEFAULT 'Outpatient',
            payment_category TEXT NOT NULL DEFAULT 'Cash',
            chief_reason TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Registered',
            created_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            completed_at TEXT DEFAULT NULL,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
            FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS services (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            price REAL NOT NULL DEFAULT 0,
            unit TEXT DEFAULT '',
            reference_range TEXT DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS invoices (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            invoice_no TEXT NOT NULL UNIQUE,
            patient_id INTEGER NOT NULL,
            encounter_id INTEGER DEFAULT NULL,
            payment_category TEXT NOT NULL DEFAULT 'Cash',
            subtotal REAL NOT NULL DEFAULT 0,
            discount REAL NOT NULL DEFAULT 0,
            total_amount REAL NOT NULL DEFAULT 0,
            paid_amount REAL NOT NULL DEFAULT 0,
            balance REAL NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'Unpaid',
            created_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
            FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS invoice_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            invoice_id INTEGER NOT NULL,
            service_id INTEGER DEFAULT NULL,
            description TEXT NOT NULL,
            qty INTEGER NOT NULL DEFAULT 1,
            unit_price REAL NOT NULL DEFAULT 0,
            line_total REAL NOT NULL DEFAULT 0,
            FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            receipt_no TEXT NOT NULL UNIQUE,
            invoice_id INTEGER NOT NULL,
            patient_id INTEGER NOT NULL,
            amount REAL NOT NULL,
            payment_method TEXT NOT NULL DEFAULT 'Cash',
            tx_type TEXT NOT NULL DEFAULT 'Payment',
            notes TEXT DEFAULT '',
            received_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS nursing_assessments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            encounter_id INTEGER NOT NULL,
            patient_id INTEGER NOT NULL,
            bp_systolic INTEGER DEFAULT NULL,
            bp_diastolic INTEGER DEFAULT NULL,
            pulse_rate INTEGER DEFAULT NULL,
            respiratory_rate INTEGER DEFAULT NULL,
            temperature REAL DEFAULT NULL,
            spo2 INTEGER DEFAULT NULL,
            weight_kg REAL DEFAULT NULL,
            height_cm REAL DEFAULT NULL,
            bmi REAL DEFAULT NULL,
            pain_score INTEGER DEFAULT 0,
            triage_category TEXT NOT NULL DEFAULT 'Standard',
            initial_assessment TEXT DEFAULT '',
            nursing_notes TEXT DEFAULT '',
            recorded_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS consultations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            encounter_id INTEGER NOT NULL,
            patient_id INTEGER NOT NULL,
            doctor_id INTEGER DEFAULT NULL,
            chief_complaint TEXT DEFAULT '',
            hpi TEXT DEFAULT '',
            physical_exam TEXT DEFAULT '',
            diagnosis TEXT DEFAULT '',
            treatment_plan TEXT DEFAULT '',
            clinical_notes TEXT DEFAULT '',
            follow_up_date TEXT DEFAULT '',
            referral_notes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'In Progress',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            completed_at TEXT DEFAULT NULL,
            FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS lab_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_no TEXT NOT NULL UNIQUE,
            encounter_id INTEGER NOT NULL,
            patient_id INTEGER NOT NULL,
            service_id INTEGER DEFAULT NULL,
            test_name TEXT NOT NULL,
            priority TEXT NOT NULL DEFAULT 'Routine',
            clinical_notes TEXT DEFAULT '',
            specimen_type TEXT DEFAULT '',
            specimen_id TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Requested',
            result_value TEXT DEFAULT '',
            unit TEXT DEFAULT '',
            reference_range TEXT DEFAULT '',
            is_critical INTEGER NOT NULL DEFAULT 0,
            rejection_reason TEXT DEFAULT '',
            requested_by INTEGER DEFAULT NULL,
            verified_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            verified_at TEXT DEFAULT NULL,
            FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS imaging_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_no TEXT NOT NULL UNIQUE,
            encounter_id INTEGER NOT NULL,
            patient_id INTEGER NOT NULL,
            service_id INTEGER DEFAULT NULL,
            exam_name TEXT NOT NULL,
            modality TEXT DEFAULT 'X-Ray',
            scheduled_at TEXT DEFAULT '',
            clinical_notes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Requested',
            findings TEXT DEFAULT '',
            report_text TEXT DEFAULT '',
            image_path TEXT DEFAULT '',
            requested_by INTEGER DEFAULT NULL,
            verified_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            verified_at TEXT DEFAULT NULL,
            FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS suppliers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT DEFAULT '',
            email TEXT DEFAULT '',
            address TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS drugs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            dosage_form TEXT DEFAULT 'Tablet',
            strength TEXT DEFAULT '',
            unit_price REAL NOT NULL DEFAULT 0,
            reorder_level INTEGER NOT NULL DEFAULT 20,
            is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS drug_batches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            drug_id INTEGER NOT NULL,
            supplier_id INTEGER DEFAULT NULL,
            batch_no TEXT NOT NULL,
            expiry_date TEXT NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (drug_id) REFERENCES drugs(id) ON DELETE CASCADE,
            FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS stock_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            drug_id INTEGER NOT NULL,
            batch_id INTEGER DEFAULT NULL,
            tx_type TEXT NOT NULL,
            qty INTEGER NOT NULL,
            reference_no TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (drug_id) REFERENCES drugs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS prescriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            rx_no TEXT NOT NULL UNIQUE,
            encounter_id INTEGER NOT NULL,
            patient_id INTEGER NOT NULL,
            doctor_id INTEGER DEFAULT NULL,
            status TEXT NOT NULL DEFAULT 'Pending',
            notes TEXT DEFAULT '',
            dispensed_by INTEGER DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            dispensed_at TEXT DEFAULT NULL,
            FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
            FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS prescription_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prescription_id INTEGER NOT NULL,
            drug_id INTEGER NOT NULL,
            drug_name TEXT NOT NULL,
            dosage TEXT NOT NULL,
            frequency TEXT DEFAULT '',
            duration_days INTEGER DEFAULT 5,
            qty_prescribed INTEGER NOT NULL DEFAULT 1,
            qty_dispensed INTEGER NOT NULL DEFAULT 0,
            instructions TEXT DEFAULT '',
            FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT NULL,
            username TEXT DEFAULT '',
            role TEXT DEFAULT '',
            action TEXT NOT NULL,
            entity TEXT DEFAULT '',
            entity_id TEXT DEFAULT '',
            details TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
    ");
    $pdo->exec("INSERT OR IGNORE INTO meta (k, v) VALUES ('sync_rev', 1);");
}

function get_sync_rev(PDO $pdo): int
{
    return (int)$pdo->query("SELECT v FROM meta WHERE k = 'sync_rev'")->fetchColumn();
}

function bump_sync_rev(PDO $pdo): void
{
    $pdo->exec("UPDATE meta SET v = v + 1 WHERE k = 'sync_rev'");
}

function log_audit(PDO $pdo, ?array $user, string $action, string $entity = '', string $entityId = '', string $details = ''): void
{
    $stmt = $pdo->prepare('INSERT INTO audit_logs (user_id, username, role, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([
        $user['uid'] ?? null,
        $user['username'] ?? 'system',
        $user['role'] ?? 'system',
        $action,
        $entity,
        $entityId,
        $details,
    ]);
}

function next_ref(PDO $pdo, string $prefix, string $table, string $col = 'id'): string
{
    $next = ((int)$pdo->query("SELECT COALESCE(MAX($col), 0) FROM $table")->fetchColumn()) + 1;
    return sprintf('%s-%s-%05d', $prefix, date('Y'), $next);
}

function seed_demo_data(PDO $pdo): void
{
    $settings = [
        'clinic_name' => 'JUPITER POLYCLINIC',
        'system_title' => 'Jupiter Polyclinic HMIS',
        'tagline' => 'Quality Healthcare, Better Tomorrow',
        'address' => 'Plot 14, Medical Avenue',
        'phone' => '+255 700 000 100',
        'currency' => 'TZS',
        'mrn_prefix' => 'PAT',
    ];
    $setStmt = $pdo->prepare('INSERT OR IGNORE INTO system_settings (k, v) VALUES (?, ?)');
    foreach ($settings as $k => $v) {
        $setStmt->execute([$k, $v]);
    }

    $depts = [
        ['General Outpatient', 'OPD'],
        ['Nursing & Triage', 'TRI'],
        ['Laboratory', 'LAB'],
        ['Radiology', 'RAD'],
        ['Pharmacy', 'PHM'],
        ['Billing & Accounts', 'FIN'],
    ];
    $deptStmt = $pdo->prepare('INSERT OR IGNORE INTO departments (name, code) VALUES (?, ?)');
    foreach ($depts as $d) {
        $deptStmt->execute($d);
    }

    // All 11 SRS roles seeded for easy testing & immediate departmental use
    $users = [
        ['admin', 'admin123', 'System Administrator', 'system_admin', 'Administration'],
        ['director', 'director123', 'Dr. Grace Mwakasege', 'hospital_admin', 'Administration'],
        ['reception', 'reception123', 'Amina Hassan', 'receptionist', 'General Outpatient'],
        ['cashier', 'cashier123', 'Peter Massawe', 'cashier', 'Billing & Accounts'],
        ['nurse', 'nurse123', 'Nurse Mary John', 'nurse', 'Nursing & Triage'],
        ['doctor', 'doctor123', 'Dr. John M. Doe', 'doctor', 'General Outpatient'],
        ['lab', 'lab123', 'Lab Tech Kelvin', 'lab_tech', 'Laboratory'],
        ['radiology', 'rad123', 'Rad. Joseph Kimaro', 'radiologist', 'Radiology'],
        ['pharmacy', 'pharm123', 'Pharm. Neema Paul', 'pharmacist', 'Pharmacy'],
        ['accountant', 'acc123', 'Grace Shayo', 'accountant', 'Billing & Accounts'],
        ['auditor', 'audit123', 'Daniel Mollel', 'auditor', 'Administration'],
    ];
    $uStmt = $pdo->prepare('INSERT INTO users (username, password_hash, full_name, role, department) VALUES (?, ?, ?, ?, ?)');
    foreach ($users as $u) {
        $uStmt->execute([$u[0], password_hash($u[1], PASSWORD_DEFAULT), $u[2], $u[3], $u[4]]);
    }

    // Service catalogue (Registration, Consultation, Lab, Radiology)
    $services = [
        ['REG-001', 'Patient Registration & File', 'Registration', 5000, '', ''],
        ['CON-001', 'General Doctor Consultation', 'Consultation', 20000, '', ''],
        ['CON-002', 'Specialist Consultation', 'Consultation', 35000, '', ''],
        ['LAB-001', 'Complete Blood Count (CBC)', 'Laboratory', 15000, 'x10^9/L', '4.0 - 11.0'],
        ['LAB-002', 'Malaria Rapid Test (mRDT)', 'Laboratory', 8000, 'Qualitative', 'Negative'],
        ['LAB-003', 'Fasting Blood Glucose', 'Laboratory', 10000, 'mmol/L', '3.9 - 5.5'],
        ['LAB-004', 'Urinalysis', 'Laboratory', 8000, 'Qualitative', 'Normal'],
        ['RAD-001', 'Chest X-Ray (PA View)', 'Radiology', 35000, '', ''],
        ['RAD-002', 'Abdominal Ultrasound', 'Radiology', 45000, '', ''],
        ['RAD-003', 'Obstetric Ultrasound', 'Radiology', 40000, '', ''],
    ];
    $sStmt = $pdo->prepare('INSERT INTO services (code, name, category, price, unit, reference_range) VALUES (?, ?, ?, ?, ?, ?)');
    foreach ($services as $s) {
        $sStmt->execute($s);
    }

    // Suppliers & Drugs with FEFO batches
    $pdo->exec("INSERT INTO suppliers (name, phone, email, address) VALUES ('MedSupply East Africa', '+255 711 222 333', 'orders@medsupply.local', 'Industrial Area')");
    $drugs = [
        ['DRG-001', 'Paracetamol 500mg', 'Tablet', '500mg', 200, 50],
        ['DRG-002', 'Amoxicillin 500mg', 'Capsule', '500mg', 500, 40],
        ['DRG-003', 'Artemether-Lumefantrine (ALU)', 'Tablet', '20/120mg', 4500, 25],
        ['DRG-004', 'Omeprazole 20mg', 'Capsule', '20mg', 400, 30],
        ['DRG-005', 'Ibuprofen 400mg', 'Tablet', '400mg', 300, 40],
    ];
    $dStmt = $pdo->prepare('INSERT INTO drugs (code, name, dosage_form, strength, unit_price, reorder_level) VALUES (?, ?, ?, ?, ?, ?)');
    foreach ($drugs as $dr) {
        $dStmt->execute($dr);
    }

    $bStmt = $pdo->prepare('INSERT INTO drug_batches (drug_id, supplier_id, batch_no, expiry_date, quantity) VALUES (?, 1, ?, ?, ?)');
    $bStmt->execute([1, 'PCM-2026-A', '2027-06-30', 250]);
    $bStmt->execute([1, 'PCM-2026-B', '2028-01-15', 300]);
    $bStmt->execute([2, 'AMX-2026-A', '2027-04-30', 180]);
    $bStmt->execute([3, 'ALU-2026-A', '2027-03-31', 60]);
    $bStmt->execute([4, 'OMP-2026-A', '2027-09-30', 120]);
    $bStmt->execute([5, 'IBU-2026-A', '2027-08-15', 15]); // low stock demo alert

    // Sample patients, encounter, invoice, nursing assessment
    $pdo->exec("INSERT INTO patients (mrn, full_name, first_name, last_name, dob, gender, phone, address, blood_group, payment_category, next_of_kin_name, next_of_kin_phone, next_of_kin_relation, allergies, status) VALUES ('PAT-2026-00001', 'Neema Joseph Mganga', 'Neema', 'Mganga', '1992-05-14', 'Female', '0754 123 456', 'Mbezi Beach', 'O+', 'Cash', 'Joseph Mganga', '0754 111 222', 'Father', 'None', 'Active')");
    $pdo->exec("INSERT INTO patients (mrn, full_name, first_name, last_name, dob, gender, phone, address, blood_group, payment_category, next_of_kin_name, next_of_kin_phone, next_of_kin_relation, allergies, status) VALUES ('PAT-2026-00002', 'Baraka Emmanuel', 'Baraka', 'Emmanuel', '1985-10-03', 'Male', '0713 555 888', 'Kinondoni', 'A+', 'NHIF', 'Sarah Baraka', '0713 444 777', 'Spouse', 'Penicillin', 'Inactive')");

    $pdo->exec("INSERT INTO encounters (visit_no, patient_id, department, doctor_id, chief_reason, status, approval_status, created_by) VALUES ('VIS-2026-00001', 1, 'General Outpatient', 6, 'Fever and headache for 2 days', 'Waiting Doctor', 'Approved', 3)");
    $pdo->exec("INSERT INTO encounters (visit_no, patient_id, department, doctor_id, chief_reason, status, approval_status, created_by) VALUES ('VIS-2026-00002', 2, 'General Outpatient', 6, 'Routine checkup', 'Registered', 'Pending Approval', 3)");

    $pdo->exec("INSERT INTO nursing_assessments (encounter_id, patient_id, bp_systolic, bp_diastolic, pulse_rate, respiratory_rate, temperature, spo2, weight_kg, height_cm, bmi, pain_score, triage_category, initial_assessment, nursing_notes, recorded_by) VALUES (1, 1, 118, 76, 84, 18, 38.2, 98, 62.5, 165, 22.96, 3, 'Urgent', 'Febrile, alert and oriented', 'Triage completed; referred to Dr. John M. Doe', 5)");

    $pdo->exec("INSERT INTO invoices (invoice_no, patient_id, encounter_id, payment_category, subtotal, discount, total_amount, paid_amount, balance, status, created_by) VALUES ('INV-2026-00001', 1, 1, 'Cash', 25000, 0, 25000, 25000, 0, 'Paid', 4)");
    $pdo->exec("INSERT INTO invoice_items (invoice_id, service_id, description, qty, unit_price, line_total) VALUES (1, 1, 'Patient Registration & File', 1, 5000, 5000), (1, 2, 'General Doctor Consultation', 1, 20000, 20000)");
    $pdo->exec("INSERT INTO payments (receipt_no, invoice_id, patient_id, amount, payment_method, tx_type, received_by) VALUES ('RCP-2026-00001', 1, 1, 25000, 'Cash', 'Payment', 4)");

    $pdo->exec("INSERT INTO lab_requests (request_no, encounter_id, patient_id, service_id, test_name, priority, status, requested_by) VALUES ('LAB-2026-00001', 1, 1, 5, 'Malaria Rapid Test (mRDT)', 'Urgent', 'Requested', 6)");
    log_audit($pdo, null, 'SYSTEM_INIT', 'system', '1', 'Initialized Jupiter Polyclinic HMIS database');
}
