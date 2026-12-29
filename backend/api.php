<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/modules/registration_billing.php';
require_once __DIR__ . '/modules/clinical.php';
require_once __DIR__ . '/modules/pharmacy_admin.php';
require_once __DIR__ . '/modules/system_admin.php';
require_once __DIR__ . '/modules/workflow.php';

ini_set('log_errors', '1');
ini_set('display_errors', '0');
ini_set('error_log', __DIR__ . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'error.log');

function json_response(mixed $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function handle_api_request(string $uriPath, string $method): void
{
    if ($method === 'OPTIONS') {
        json_response(['ok' => true], 200);
    }

    $pdo = get_db();
    ensure_system_tables($pdo);
    ensure_workflow_tables($pdo);
    ensure_claims_tables($pdo);
    backfill_charges($pdo);
    $path = '/' . trim(substr($uriPath, strlen('/api')), '/');
    $segments = $path === '/' ? [] : explode('/', trim($path, '/'));
    $resource = $segments[0] ?? '';
    $sub = $segments[1] ?? null;
    $id = null;
    foreach ($segments as $seg) {
        if (ctype_digit($seg)) {
            $id = (int)$seg;
        }
    }

    if ($resource === 'health' && $method === 'GET') {
        $hostName = gethostname() ?: 'localhost';
        $lanIps = [];
        $resolved = gethostbynamel($hostName);
        if (is_array($resolved)) {
            foreach ($resolved as $ip) {
                if ($ip !== '127.0.0.1' && !str_starts_with($ip, '169.254.')) {
                    $lanIps[] = $ip;
                }
            }
        }
        $settingsRows = $pdo->query('SELECT k, v FROM system_settings')->fetchAll();
        $settings = [];
        foreach ($settingsRows as $r) $settings[$r['k']] = $r['v'];

        json_response([
            'status' => 'ok',
            'server_time' => date('Y-m-d H:i:s'),
            'host' => $hostName,
            'port' => $_SERVER['SERVER_PORT'] ?? '8080',
            'lan_ips' => array_values(array_unique($lanIps)),
            'php_version' => PHP_VERSION,
            'clinic_name' => $settings['clinic_name'] ?? 'JUPITER POLYCLINIC',
            'system_title' => $settings['system_title'] ?? 'Jupiter Polyclinic HMIS',
            'tagline' => $settings['tagline'] ?? 'Quality Healthcare, Better Tomorrow',
            'currency' => $settings['currency'] ?? 'TZS',
        ]);
    }

    if ($resource === 'login' && $method === 'POST') {
        $body = read_json_body();
        $username = trim((string)($body['username'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if ($username === '' || $password === '') {
            json_response(['error' => 'Username and password are required.'], 400);
        }
        $stmt = $pdo->prepare('SELECT id, username, password_hash, full_name, role, department, is_active, failed_attempts, locked_until FROM users WHERE username = ?');
        $stmt->execute([$username]);
        $user = $stmt->fetch();
        if ($user && (int)$user['locked_until'] > time()) {
            record_login($pdo, (int)$user['id'], $username, false, 'Account locked');
            json_response(['error' => 'Account temporarily locked after repeated failed sign-ins. Try again later or contact the System Administrator.'], 423);
        }
        if (!$user || !password_verify($password, $user['password_hash'])) {
            if ($user) {
                $max = max(3, (int)system_setting($pdo, 'lockout_attempts', '5'));
                $mins = max(1, (int)system_setting($pdo, 'lockout_minutes', '15'));
                $attempts = (int)$user['failed_attempts'] + 1;
                $lockUntil = $attempts >= $max ? time() + $mins * 60 : 0;
                $pdo->prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')->execute([$lockUntil ? 0 : $attempts, $lockUntil, $user['id']]);
            }
            record_login($pdo, $user ? (int)$user['id'] : null, $username, false, 'Invalid credentials');
            json_response(['error' => 'Invalid username or password.'], 401);
        }
        if ((int)$user['is_active'] !== 1) {
            record_login($pdo, (int)$user['id'], $username, false, 'Account deactivated');
            json_response(['error' => 'This account is deactivated. Contact System Administrator.'], 403);
        }
        $pdo->prepare('UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?')->execute([$user['id']]);
        record_login($pdo, (int)$user['id'], $username, true);
        $timeoutMin = (int)($pdo->query("SELECT v FROM system_settings WHERE k = 'session_timeout_minutes'")->fetchColumn() ?: 60);
        $token = create_token($pdo, $user, $timeoutMin);
        $access = resolve_user_access($pdo, (int)$user['id'], (string)$user['role']);
        log_audit($pdo, ['uid' => (int)$user['id'], 'username' => $user['username'], 'role' => $user['role']], 'USER_LOGIN', 'users', (string)$user['id'], 'Signed in');
        json_response([
            'token' => $token,
            'user' => [
                'id' => (int)$user['id'],
                'username' => $user['username'],
                'full_name' => $user['full_name'],
                'role' => $user['role'],
                'roles' => $access['roles'],
                'department' => $user['department'],
                'permissions' => $access['permissions'],
                'emergency_active' => $access['emergency_active'],
                'emergency_expires' => $access['emergency_expires'],
            ],
        ]);
    }

    // Serve uploaded radiology images safely
    if ($resource === 'radiology-file' && $sub && $method === 'GET') {
        $safeName = basename($sub);
        $filePath = __DIR__ . '/uploads/radiology/' . $safeName;
        if (!is_file($filePath)) {
            http_response_code(404);
            exit;
        }
        $ext = strtolower(pathinfo($filePath, PATHINFO_EXTENSION));
        $mime = match ($ext) {
            'png' => 'image/png',
            'jpg', 'jpeg' => 'image/jpeg',
            'webp' => 'image/webp',
            'pdf' => 'application/pdf',
            default => 'application/octet-stream',
        };
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($filePath));
        readfile($filePath);
        exit;
    }

    // All routes below require valid auth token
    $currentUser = require_auth($pdo);
    maybe_auto_backup($pdo);

    if ($resource === 'me' && $method === 'GET') {
        json_response(['user' => $currentUser]);
    }

    if ($resource === 'logout' && $method === 'POST') {
        if (!empty($currentUser['sid'])) {
            $pdo->prepare('UPDATE user_sessions SET revoked = 1 WHERE session_id = ?')->execute([$currentUser['sid']]);
        }
        log_audit($pdo, $currentUser, 'USER_LOGOUT', 'users', (string)$currentUser['uid'], 'Signed out');
        json_response(['ok' => true]);
    }

    if ($resource === 'roles' && $method === 'GET') {
        require_perm($currentUser, 'admin.users', 'audit.view');
        json_response([
            'roles' => get_all_role_definitions(),
            'all_permissions' => get_all_permission_keys(),
        ]);
    }

    if ($resource === 'emergency-access' && $method === 'DELETE') {
        $pdo->prepare('UPDATE emergency_access_logs SET expires_at = ? WHERE user_id = ? AND expires_at > ?')->execute([time(), $currentUser['uid'], time()]);
        log_audit($pdo, $currentUser, 'EMERGENCY_ACCESS_ENDED', 'users', (string)$currentUser['uid'], 'Emergency access ended by the user');
        bump_sync_rev($pdo);
        json_response(['ok' => true]);
    }

    if ($resource === 'emergency-access' && $method === 'POST') {
        require_perm($currentUser, 'nursing.record', 'consultation.write', 'lab.process', 'radiology.process', 'pharmacy.dispense');
        $body = read_json_body();
        $reason = trim((string)($body['reason'] ?? ''));
        if (strlen($reason) < 5) {
            json_response(['error' => 'A valid clinical emergency reason (min 5 chars) is required.'], 400);
        }
        $expiresAt = time() + 3600; // 60 minutes audited emergency access
        $pdo->prepare('INSERT INTO emergency_access_logs (user_id, reason, expires_at) VALUES (?, ?, ?)')
            ->execute([$currentUser['uid'], $reason, $expiresAt]);
        log_audit($pdo, $currentUser, 'EMERGENCY_ACCESS_GRANTED', 'users', (string)$currentUser['uid'], "Emergency access (60m): $reason");
        bump_sync_rev($pdo);
        json_response(['ok' => true, 'expires_at' => date('Y-m-d H:i:s', $expiresAt)]);
    }

    if ($resource === 'sessions') {
        if ($method === 'GET') {
            require_perm($currentUser, 'admin.security', 'audit.view');
            $rows = $pdo->query("SELECT s.session_id, s.ip_address, s.last_activity, s.expires_at, s.revoked, s.created_at, u.username, u.full_name, u.role FROM user_sessions s JOIN users u ON u.id = s.user_id ORDER BY s.last_activity DESC LIMIT 100")->fetchAll();
            json_response($rows);
        }
        if ($method === 'DELETE' && $sub) {
            $stmt = $pdo->prepare('SELECT * FROM user_sessions WHERE session_id = ?');
            $stmt->execute([$sub]);
            $sess = $stmt->fetch();
            if (!$sess) json_response(['error' => 'Session not found.'], 404);
            if ((int)$sess['user_id'] !== (int)$currentUser['uid']) {
                require_perm($currentUser, 'admin.security');
            }
            $pdo->prepare('UPDATE user_sessions SET revoked = 1 WHERE session_id = ?')->execute([$sub]);
            log_audit($pdo, $currentUser, 'SESSION_REVOKED', 'user_sessions', $sub, "Revoked session for user #{$sess['user_id']}");
            bump_sync_rev($pdo);
            json_response(['ok' => true]);
        }
    }

    if ($resource === 'my-sessions' && $method === 'GET') {
        $stmt = $pdo->prepare('SELECT session_id, ip_address, last_activity, expires_at, revoked, created_at FROM user_sessions WHERE user_id = ? ORDER BY last_activity DESC LIMIT 20');
        $stmt->execute([$currentUser['uid']]);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['is_current'] = ($r['session_id'] === ($currentUser['sid'] ?? ''));
        }
        json_response($rows);
    }

    if ($resource === 'access-requests') {
        handle_access_requests($pdo, $method, $id, $currentUser);
    }

    if ($resource === 'sync' && $method === 'GET') {
        json_response(['rev' => get_sync_rev($pdo)]);
    }

    if ($resource === 'change-password' && $method === 'POST') {
        $body = read_json_body();
        $oldPw = (string)($body['current_password'] ?? '');
        $newPw = (string)($body['new_password'] ?? '');
        $minPw = max(8, (int)system_setting($pdo, 'min_password_length', '8'));
        if (strlen($newPw) < $minPw) json_response(['error' => "New password must be at least $minPw characters."], 400);
        $row = $pdo->query('SELECT password_hash FROM users WHERE id = ' . (int)$currentUser['uid'])->fetch();
        if (!$row || !password_verify($oldPw, $row['password_hash'])) {
            json_response(['error' => 'Current password is incorrect.'], 400);
        }
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash($newPw, PASSWORD_DEFAULT), $currentUser['uid']]);
        log_audit($pdo, $currentUser, 'PASSWORD_CHANGED', 'users', (string)$currentUser['uid'], 'User changed password');
        json_response(['ok' => true]);
    }

    if ($resource === 'dashboard' && $method === 'GET') {
        $today = date('Y-m-d');
        $totalPatients = (int)$pdo->query('SELECT COUNT(*) FROM patients')->fetchColumn();
        $todayVisits = (int)$pdo->query("SELECT COUNT(*) FROM encounters WHERE date(created_at) = '$today'")->fetchColumn();
        $waitingTriage = (int)$pdo->query("SELECT COUNT(*) FROM encounters WHERE status IN ('Registered', 'Triage')")->fetchColumn();
        $waitingDoctor = (int)$pdo->query("SELECT COUNT(*) FROM encounters WHERE status IN ('Waiting Doctor', 'In Consultation')")->fetchColumn();
        $pendingLabs = (int)$pdo->query("SELECT COUNT(*) FROM lab_requests WHERE status != 'Verified' AND status != 'Rejected'")->fetchColumn();
        $pendingRads = (int)$pdo->query("SELECT COUNT(*) FROM imaging_requests WHERE status != 'Verified'")->fetchColumn();
        $pendingRx = (int)$pdo->query("SELECT COUNT(*) FROM prescriptions WHERE status = 'Pending'")->fetchColumn();
        $todayRevenue = (float)$pdo->query("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE date(created_at) = '$today'")->fetchColumn();
        $unpaidBalance = (float)$pdo->query("SELECT COALESCE(SUM(balance), 0) FROM invoices WHERE balance > 0")->fetchColumn();

        $showPatientsCount = has_perm($currentUser, 'patients.create') || has_perm($currentUser, 'nursing.view') || has_perm($currentUser, 'consultation.view') || has_perm($currentUser, 'audit.view');
        $showVisitsToday = $showPatientsCount || has_perm($currentUser, 'reports.financial');
        $showActiveQueue = has_perm($currentUser, 'visits.create') || has_perm($currentUser, 'nursing.view') || has_perm($currentUser, 'consultation.view') || has_perm($currentUser, 'audit.view');
        $showFinance = has_perm($currentUser, 'billing.collect_payment') || has_perm($currentUser, 'reports.financial');

        $queue = $showActiveQueue
            ? $pdo->query("SELECT e.*, p.mrn, p.full_name AS patient_name, u.full_name AS doctor_name FROM encounters e JOIN patients p ON p.id = e.patient_id LEFT JOIN users u ON u.id = e.doctor_id WHERE e.status != 'Completed' ORDER BY e.id DESC LIMIT 12")->fetchAll()
            : [];
        $recentLogs = has_perm($currentUser, 'audit.view')
            ? $pdo->query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8')->fetchAll()
            : [];

        json_response([
            'stats' => [
                'total_patients' => $showPatientsCount ? $totalPatients : null,
                'today_visits' => $showVisitsToday ? $todayVisits : null,
                'waiting_triage' => has_perm($currentUser, 'nursing.view') ? $waitingTriage : null,
                'waiting_doctor' => has_perm($currentUser, 'consultation.view') ? $waitingDoctor : null,
                'pending_labs' => has_perm($currentUser, 'lab.view') ? $pendingLabs : null,
                'pending_radiology' => has_perm($currentUser, 'radiology.view') ? $pendingRads : null,
                'pending_rx' => has_perm($currentUser, 'pharmacy.view') ? $pendingRx : null,
                'today_revenue' => $showFinance ? $todayRevenue : null,
                'unpaid_balance' => $showFinance ? $unpaidBalance : null,
            ],
            'active_queue' => $queue,
            'recent_activities' => $recentLogs,
        ]);
    }

    if ($resource === 'patients') handle_patients($pdo, $method, $id, $currentUser);
    if ($resource === 'encounters') handle_encounters($pdo, $method, $id, $currentUser);
    if ($resource === 'services') handle_services($pdo, $method, $id, $currentUser);
    if ($resource === 'invoices') handle_invoices($pdo, $method, $id, $currentUser);
    if ($resource === 'adjustments') handle_adjustments($pdo, $method, $id, $currentUser);
    if ($resource === 'payments' && $id !== null && ($segments[2] ?? '') === 'reprint' && $method === 'POST') {
        handle_receipt_reprint($pdo, $id, $currentUser);
    }
    if ($resource === 'nursing') handle_nursing($pdo, $method, $currentUser);
    if ($resource === 'consultations') handle_consultations($pdo, $method, $id, $currentUser);
    if ($resource === 'lab') handle_lab($pdo, $method, $id, $currentUser);
    if ($resource === 'radiology') handle_radiology($pdo, $method, $id, $currentUser);
    if ($resource === 'pharmacy') handle_pharmacy($pdo, $method, $sub, $id, $currentUser);
    if ($resource === 'reports' && $method === 'GET') handle_reports($pdo, $currentUser);
    if ($resource === 'notifications' && $sub === 'resolve' && $method === 'POST') handle_notification_resolve($pdo, $currentUser);
    if ($resource === 'notifications' && $method === 'GET') handle_notifications($pdo, $currentUser);
    if ($resource === 'approvals' && $method === 'GET') json_response(approvals_pending_counts($pdo, $currentUser));
    if ($resource === 'ack' && $method === 'POST') handle_acknowledge($pdo, $segments, $currentUser);
    if ($resource === 'statement' && $method === 'GET') handle_statement($pdo, $id, $currentUser);
    if ($resource === 'emergency-visit' && $method === 'POST') handle_emergency_visit($pdo, $id, $currentUser);
    if ($resource === 'comments') handle_comments($pdo, $method, $currentUser);
    if ($resource === 'claims') handle_claims($pdo, $method, $id, $currentUser);
    if ($resource === 'merge-requests') handle_merge_requests($pdo, $method, $id, $currentUser);
    if ($resource === 'substitutions') handle_substitutions($pdo, $method, $id, $currentUser);
    if ($resource === 'system') handle_system($pdo, $method, $segments, $currentUser);
    if ($resource === 'users') handle_admin_users($pdo, $method, $id, $currentUser);
    if ($resource === 'settings') handle_settings($pdo, $method, $currentUser);

    if ($resource === 'audit-logs' && $method === 'GET') {
        require_perm($currentUser, 'audit.view');
        json_response($pdo->query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200')->fetchAll());
    }

    if ($resource === 'audit-findings') {
        if ($method === 'GET') {
            require_perm($currentUser, 'audit.view');
            json_response($pdo->query('SELECT * FROM audit_findings ORDER BY id DESC LIMIT 100')->fetchAll());
        }
        if ($method === 'POST') {
            require_perm($currentUser, 'audit.findings');
            $body = read_json_body();
            $finding = trim((string)($body['finding'] ?? ''));
            if ($finding === '') json_response(['error' => 'Audit finding text is required.'], 400);
            $stmt = $pdo->prepare('INSERT INTO audit_findings (auditor_id, auditor_name, category, severity, finding) VALUES (?, ?, ?, ?, ?)');
            $stmt->execute([
                $currentUser['uid'],
                $currentUser['full_name'],
                trim((string)($body['category'] ?? 'General')),
                trim((string)($body['severity'] ?? 'Low')),
                $finding,
            ]);
            log_audit($pdo, $currentUser, 'AUDIT_FINDING_RECORDED', 'audit_findings', (string)$pdo->lastInsertId(), $finding);
            bump_sync_rev($pdo);
            json_response(['ok' => true], 201);
        }
    }

    if ($resource === 'departments') {
        if ($method === 'GET') {
            json_response($pdo->query('SELECT * FROM departments ORDER BY name ASC')->fetchAll());
        }
        if ($method === 'POST') {
            require_perm($currentUser, 'admin.settings', 'admin.departments');
            $body = read_json_body();
            $name = trim((string)($body['name'] ?? ''));
            $code = trim((string)($body['code'] ?? ''));
            if ($name === '' || $code === '') json_response(['error' => 'Department name and code are required.'], 400);
            $pdo->prepare('INSERT INTO departments (name, code) VALUES (?, ?)')->execute([$name, strtoupper($code)]);
            log_audit($pdo, $currentUser, 'DEPARTMENT_ADDED', 'departments', $code, $name);
            bump_sync_rev($pdo);
            json_response(['ok' => true], 201);
        }
    }

    if ($resource === 'backup' && $method === 'GET') {
        require_perm($currentUser, 'admin.backup');
        $tmpFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'jupiter_hmis_backup_' . date('Ymd_His') . '.db';
        if (file_exists($tmpFile)) @unlink($tmpFile);
        $escaped = str_replace("'", "''", $tmpFile);
        $pdo->exec("VACUUM INTO '$escaped'");
        log_audit($pdo, $currentUser, 'DATABASE_BACKUP', 'system', '', basename($tmpFile));
        header('Content-Type: application/octet-stream');
        header('Content-Disposition: attachment; filename="jupiter_polyclinic_backup_' . date('Y-m-d_His') . '.db"');
        header('Content-Length: ' . filesize($tmpFile));
        readfile($tmpFile);
        @unlink($tmpFile);
        exit;
    }

    json_response(['error' => 'Endpoint not found.'], 404);
}
