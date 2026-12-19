<?php
declare(strict_types=1);

const APP_VERSION = '1.1.0';

function system_data_dir(): string
{
    return dirname(__DIR__) . DIRECTORY_SEPARATOR . 'data';
}

function system_backup_dir(): string
{
    $dir = system_data_dir() . DIRECTORY_SEPARATOR . 'backups';
    if (!is_dir($dir)) @mkdir($dir, 0775, true);
    return $dir;
}

function ensure_system_tables(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS login_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT NULL,
            username TEXT NOT NULL DEFAULT '',
            success INTEGER NOT NULL DEFAULT 0,
            reason TEXT NOT NULL DEFAULT '',
            ip_address TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
    ");
    add_column_if_missing($pdo, 'lab_requests', 'ack_by', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'lab_requests', 'ack_at', 'TEXT DEFAULT NULL');
    add_column_if_missing($pdo, 'imaging_requests', 'ack_by', 'INTEGER DEFAULT NULL');
    add_column_if_missing($pdo, 'imaging_requests', 'ack_at', 'TEXT DEFAULT NULL');
    add_column_if_missing($pdo, 'users', 'failed_attempts', 'INTEGER NOT NULL DEFAULT 0');
    add_column_if_missing($pdo, 'users', 'locked_until', 'INTEGER NOT NULL DEFAULT 0');
}

function system_setting(PDO $pdo, string $key, string $default): string
{
    $stmt = $pdo->prepare('SELECT v FROM system_settings WHERE k = ?');
    $stmt->execute([$key]);
    $v = $stmt->fetchColumn();
    return ($v === false || $v === '') ? $default : (string)$v;
}

function record_login(PDO $pdo, ?int $userId, string $username, bool $ok, string $reason = ''): void
{
    $pdo->prepare('INSERT INTO login_history (user_id, username, success, reason, ip_address) VALUES (?, ?, ?, ?, ?)')
        ->execute([$userId, $username, $ok ? 1 : 0, $reason, (string)($_SERVER['REMOTE_ADDR'] ?? '')]);
}

function create_backup_file(PDO $pdo, string $label = 'manual'): string
{
    $name = 'hospital_' . $label . '_' . date('Ymd_His') . '.db';
    $path = system_backup_dir() . DIRECTORY_SEPARATOR . $name;
    $escaped = str_replace("'", "''", $path);
    $pdo->exec("VACUUM INTO '$escaped'");
    prune_backups($pdo);
    return $name;
}

function list_backup_files(): array
{
    $out = [];
    foreach (glob(system_backup_dir() . DIRECTORY_SEPARATOR . '*.db') ?: [] as $f) {
        $out[] = ['name' => basename($f), 'size' => filesize($f), 'created_at' => date('Y-m-d H:i:s', filemtime($f))];
    }
    usort($out, fn($a, $b) => strcmp($b['created_at'], $a['created_at']));
    return $out;
}

function prune_backups(PDO $pdo): void
{
    $keep = max(3, (int)system_setting($pdo, 'backup_retention', '14'));
    foreach (array_slice(list_backup_files(), $keep) as $old) {
        @unlink(system_backup_dir() . DIRECTORY_SEPARATOR . $old['name']);
    }
}

function maybe_auto_backup(PDO $pdo): void
{
    $schedule = system_setting($pdo, 'backup_schedule', 'daily');
    if ($schedule === 'off') return;
    $interval = $schedule === 'weekly' ? 7 * 86400 : 86400;
    $files = list_backup_files();
    $last = $files ? strtotime($files[0]['created_at']) : 0;
    if (time() - $last >= $interval) {
        try {
            create_backup_file($pdo, 'auto');
        } catch (Throwable $e) {
            error_log('Auto backup failed: ' . $e->getMessage());
        }
    }
}

function safe_backup_name(string $name): string
{
    if (!preg_match('/^hospital_[a-z]+_\d{8}_\d{6}\.db$/', $name)) {
        json_response(['error' => 'Invalid backup name.'], 400);
    }
    $path = system_backup_dir() . DIRECTORY_SEPARATOR . $name;
    if (!is_file($path)) json_response(['error' => 'Backup not found.'], 404);
    return $path;
}

function handle_system(PDO $pdo, string $method, array $segments, array $user): never
{
    $sub = $segments[1] ?? '';
    $arg = $segments[2] ?? '';

    if ($sub === 'overview' && $method === 'GET') {
        require_perm($user, 'admin.health', 'admin.backup_status');
        $now = time();
        $dbPath = system_data_dir() . DIRECTORY_SEPARATOR . 'hospital.db';
        $backups = list_backup_files();
        $errLog = system_data_dir() . DIRECTORY_SEPARATOR . 'error.log';
        json_response([
            'app_version' => APP_VERSION,
            'php_version' => PHP_VERSION,
            'server_time' => date('Y-m-d H:i:s'),
            'db_size' => is_file($dbPath) ? filesize($dbPath) : 0,
            'disk_free' => @disk_free_space(system_data_dir()) ?: 0,
            'disk_total' => @disk_total_space(system_data_dir()) ?: 0,
            'users_total' => (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'users_active' => (int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_active = 1')->fetchColumn(),
            'users_locked' => (int)$pdo->query("SELECT COUNT(*) FROM users WHERE locked_until > $now")->fetchColumn(),
            'sessions_active' => (int)$pdo->query("SELECT COUNT(*) FROM user_sessions WHERE revoked = 0 AND expires_at > $now")->fetchColumn(),
            'failed_logins_24h' => (int)$pdo->query("SELECT COUNT(*) FROM login_history WHERE success = 0 AND created_at >= datetime('now','localtime','-1 day')")->fetchColumn(),
            'pending_access_requests' => (int)$pdo->query("SELECT COUNT(*) FROM access_requests WHERE status = 'Pending'")->fetchColumn(),
            'last_backup' => $backups[0]['created_at'] ?? null,
            'backup_count' => count($backups),
            'backup_schedule' => system_setting($pdo, 'backup_schedule', 'daily'),
            'error_log_size' => is_file($errLog) ? filesize($errLog) : 0,
        ]);
    }

    if ($sub === 'errors' && $method === 'GET') {
        require_perm($user, 'admin.health');
        $errLog = system_data_dir() . DIRECTORY_SEPARATOR . 'error.log';
        $lines = is_file($errLog) ? array_slice(file($errLog, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [], -100) : [];
        json_response(array_reverse($lines));
    }

    if ($sub === 'login-history' && $method === 'GET') {
        require_perm($user, 'admin.security', 'audit.view');
        json_response($pdo->query('SELECT * FROM login_history ORDER BY id DESC LIMIT 200')->fetchAll());
    }

    if ($sub === 'locked' && $method === 'GET') {
        require_perm($user, 'admin.users', 'admin.security');
        $now = time();
        json_response($pdo->query("SELECT id, username, full_name, role, failed_attempts, locked_until FROM users WHERE locked_until > $now ORDER BY full_name")->fetchAll());
    }

    if ($sub === 'policy') {
        require_perm($user, 'admin.security');
        $keys = ['session_timeout_minutes' => '60', 'min_password_length' => '8', 'lockout_attempts' => '5', 'lockout_minutes' => '15', 'backup_schedule' => 'daily', 'backup_retention' => '14'];
        if ($method === 'GET') {
            $out = [];
            foreach ($keys as $k => $d) $out[$k] = system_setting($pdo, $k, $d);
            json_response($out);
        }
        if ($method === 'PUT') {
            $body = read_json_body();
            $stmt = $pdo->prepare('INSERT INTO system_settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
            foreach ($keys as $k => $d) {
                if (!array_key_exists($k, $body)) continue;
                $v = trim((string)$body[$k]);
                if ($k === 'backup_schedule' && !in_array($v, ['off', 'daily', 'weekly'], true)) continue;
                if ($k !== 'backup_schedule' && (!ctype_digit($v) || (int)$v < 1)) continue;
                if ($k === 'min_password_length' && (int)$v < 8) $v = '8';
                if ($k === 'session_timeout_minutes' && (int)$v < 5) $v = '5';
                $stmt->execute([$k, $v]);
            }
            log_audit($pdo, $user, 'SECURITY_POLICY_UPDATED', 'system_settings', '', json_encode($body));
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }
    }

    if ($sub === 'unlock' && $method === 'POST' && ctype_digit($arg)) {
        require_perm($user, 'admin.users');
        $pdo->prepare('UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?')->execute([(int)$arg]);
        log_audit($pdo, $user, 'ACCOUNT_UNLOCKED', 'users', $arg, 'Account unlocked by administrator');
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($sub === 'backups') {
        if ($method === 'GET' && $arg === '') {
            require_perm($user, 'admin.backup', 'admin.backup_status');
            json_response(list_backup_files());
        }
        if ($method === 'POST' && $arg === '') {
            require_perm($user, 'admin.backup');
            $name = create_backup_file($pdo, 'manual');
            log_audit($pdo, $user, 'DATABASE_BACKUP', 'system', '', $name);
            json_response(['ok' => true, 'name' => $name], 201);
        }
        if ($method === 'GET' && $arg !== '') {
            require_perm($user, 'admin.backup');
            $path = safe_backup_name($arg);
            log_audit($pdo, $user, 'BACKUP_DOWNLOADED', 'system', '', $arg);
            header('Content-Type: application/octet-stream');
            header('Content-Disposition: attachment; filename="' . $arg . '"');
            header('Content-Length: ' . filesize($path));
            readfile($path);
            exit;
        }
    }

    if ($sub === 'restore' && $method === 'POST') {
        require_perm($user, 'admin.backup');
        $body = read_json_body();
        $path = safe_backup_name((string)($body['name'] ?? ''));
        $approvedBy = trim((string)($body['approved_by'] ?? ''));
        $reason = trim((string)($body['reason'] ?? ''));
        if (($body['confirm'] ?? '') !== 'RESTORE' || $approvedBy === '' || strlen($reason) < 5) {
            json_response(['error' => 'Type RESTORE, name the hospital approver and give a reason.'], 400);
        }
        create_backup_file($pdo, 'prerestore');
        copy($path, system_data_dir() . DIRECTORY_SEPARATOR . 'restore.pending.db');
        log_audit($pdo, $user, 'RESTORE_STAGED', 'system', '', "{$body['name']} | approved by $approvedBy | $reason");
        json_response(['ok' => true, 'message' => 'Restore staged. It is applied when the server is restarted.']);
    }

    json_response(['error' => 'Endpoint not found.'], 404);
}

function approvals_pending_counts(PDO $pdo, array $user): array
{
    $out = [];
    if (has_perm($user, 'billing.approve_adjustment')) {
        $out['billing'] = (int)$pdo->query("SELECT COUNT(*) FROM adjustment_requests WHERE status = 'Pending' AND requested_by != " . (int)$user['uid'])->fetchColumn();
    }
    if (has_perm($user, 'pharmacy.approve_adjustment')) {
        $out['stock'] = (int)$pdo->query("SELECT COUNT(*) FROM stock_adjustment_requests WHERE status = 'Pending' AND requested_by != " . (int)$user['uid'])->fetchColumn();
    }
    if (has_perm($user, 'admin.access_approve')) {
        $out['access'] = (int)$pdo->query("SELECT COUNT(*) FROM access_requests WHERE status = 'Pending' AND requested_by != " . (int)$user['uid'])->fetchColumn();
    }
    if (has_perm($user, 'patients.approve_merge')) {
        $out['merge'] = (int)$pdo->query("SELECT COUNT(*) FROM patient_merge_requests WHERE status = 'Pending' AND requested_by != " . (int)$user['uid'])->fetchColumn();
    }
    return $out;
}

function handle_acknowledge(PDO $pdo, array $segments, array $user): never
{
    require_perm($user, 'consultation.write');
    $kind = $segments[1] ?? '';
    $id = (int)($segments[2] ?? 0);
    $table = $kind === 'lab' ? 'lab_requests' : ($kind === 'radiology' ? 'imaging_requests' : '');
    if ($table === '' || $id <= 0) json_response(['error' => 'Invalid acknowledgement request.'], 400);
    $row = $pdo->query("SELECT id, is_critical, ack_at FROM $table WHERE id = $id")->fetch();
    if (!$row || (int)$row['is_critical'] !== 1) json_response(['error' => 'No critical result to acknowledge.'], 404);
    if ($row['ack_at']) json_response(['ok' => true]);
    $pdo->prepare("UPDATE $table SET ack_by = ?, ack_at = ? WHERE id = ?")->execute([$user['uid'], date('Y-m-d H:i:s'), $id]);
    log_audit($pdo, $user, 'CRITICAL_RESULT_ACKNOWLEDGED', $table, (string)$id, 'Critical result acknowledged by clinician');
    bump_sync_rev($pdo);
    json_response(['ok' => true]);
}

function handle_statement(PDO $pdo, ?int $patientId, array $user): never
{
    require_perm($user, 'billing.collect_payment', 'billing.create_invoice', 'reports.reconciliation');
    if (!$patientId) json_response(['error' => 'Patient is required.'], 400);
    $p = $pdo->prepare('SELECT id, mrn, full_name, phone, payment_category FROM patients WHERE id = ?');
    $p->execute([$patientId]);
    $patient = $p->fetch();
    if (!$patient) json_response(['error' => 'Patient not found.'], 404);
    $inv = $pdo->prepare('SELECT invoice_no, created_at, total_amount, paid_amount, balance, status FROM invoices WHERE patient_id = ? ORDER BY id ASC');
    $inv->execute([$patientId]);
    $pay = $pdo->prepare('SELECT receipt_no, created_at, amount, payment_method, tx_type FROM payments WHERE patient_id = ? ORDER BY id ASC');
    $pay->execute([$patientId]);
    log_audit($pdo, $user, 'STATEMENT_GENERATED', 'patients', (string)$patientId, 'Patient payment statement generated');
    json_response(['patient' => $patient, 'invoices' => $inv->fetchAll(), 'payments' => $pay->fetchAll(), 'generated_at' => date('Y-m-d H:i:s')]);
}
