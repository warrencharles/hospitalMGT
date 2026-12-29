<?php
declare(strict_types=1);

function get_role_permissions(string $role): array
{
    $matrix = [
        'system_admin' => [
            'dashboard.view',
            'admin.users',
            'admin.settings',
            'admin.backup',
            'admin.security',
            'admin.health',
            'audit.view',
            'alerts.system',
            'users.delete_unused',
        ],
        'hospital_admin' => [
            'dashboard.view',
            'patients.view',
            'visits.view',
            'visits.all_departments',
            'billing.view',
            'billing.approve_adjustment',
            'services.manage',
            'nursing.view',
            'consultation.view',
            'lab.view',
            'radiology.view',
            'pharmacy.view',
            'pharmacy.approve_adjustment',
            'reports.operational',
            'reports.clinical',
            'reports.financial',
            'admin.departments',
            'admin.backup_status',
            'admin.suspend_request',
            'audit.view',
            'alerts.stock',
            'alerts.critical',
            'alerts.imaging',
            'admin.access_approve',
            'patients.approve_merge',
            'visits.cancel',
            'patients.delete_unused',
            'billing.cancel_invoice',
            'alerts.emergency',
        ],
        'receptionist' => [
            'dashboard.view',
            'patients.view',
            'patients.create',
            'patients.edit',
            'visits.view',
            'visits.create',
            'visits.update',
            'visits.all_departments',
            'patients.request_merge',
            'visits.cancel',
        ],
        'cashier' => [
            'dashboard.view',
            'patients.view',
            'visits.view',
            'visits.all_departments',
            'billing.view',
            'billing.create_invoice',
            'billing.collect_payment',
            'billing.request_adjustment',
            'billing.personal_report',
            'billing.claims',
            'billing.cancel_invoice',
        ],
        'nurse' => [
            'dashboard.view',
            'patients.view',
            'patients.clinical_history',
            'visits.view',
            'visits.update',
            'nursing.view',
            'nursing.record',
            'lab.view',
            'radiology.view',
            'alerts.critical',
            'alerts.imaging',
        ],
        'doctor' => [
            'dashboard.view',
            'patients.view',
            'patients.clinical_history',
            'visits.view',
            'visits.update',
            'nursing.view',
            'consultation.view',
            'consultation.write',
            'lab.view',
            'lab.request',
            'radiology.view',
            'radiology.request',
            'pharmacy.view',
            'pharmacy.prescribe',
            'reports.clinical',
            'alerts.critical',
            'alerts.imaging',
        ],
        'lab_tech' => [
            'dashboard.view',
            'patients.view',
            'visits.view',
            'lab.view',
            'lab.process',
            'lab.amend',
            'reports.clinical',
            'alerts.critical',
        ],
        'radiologist' => [
            'dashboard.view',
            'patients.view',
            'visits.view',
            'radiology.view',
            'radiology.process',
            'radiology.amend',
            'reports.clinical',
            'alerts.imaging',
        ],
        'pharmacist' => [
            'dashboard.view',
            'patients.view',
            'visits.view',
            'pharmacy.view',
            'pharmacy.dispense',
            'pharmacy.stock',
            'pharmacy.request_adjustment',
            'reports.operational',
            'alerts.stock',
        ],
        'accountant' => [
            'dashboard.view',
            'patients.view',
            'visits.view',
            'visits.all_departments',
            'billing.view',
            'reports.financial',
            'reports.operational',
            'reports.reconciliation',
            'billing.claims_pay',
        ],
        'auditor' => [
            'dashboard.view',
            'patients.view',
            'patients.clinical_history',
            'visits.view',
            'visits.all_departments',
            'billing.view',
            'nursing.view',
            'consultation.view',
            'lab.view',
            'radiology.view',
            'pharmacy.view',
            'reports.operational',
            'reports.clinical',
            'reports.financial',
            'reports.reconciliation',
            'audit.view',
            'audit.findings',
            'admin.backup_status',
            'alerts.emergency',
        ],
    ];

    return $matrix[$role] ?? ['dashboard.view'];
}

function get_all_role_definitions(): array
{
    $roles = [
        'system_admin' => 'System Administrator',
        'hospital_admin' => 'Hospital Administrator',
        'receptionist' => 'Receptionist',
        'cashier' => 'Cashier',
        'nurse' => 'Nurse',
        'doctor' => 'Doctor',
        'lab_tech' => 'Laboratory Technician',
        'radiologist' => 'Radiology Personnel',
        'pharmacist' => 'Pharmacist',
        'accountant' => 'Accountant',
        'auditor' => 'Auditor',
    ];
    $out = [];
    foreach ($roles as $key => $label) {
        $out[] = [
            'role' => $key,
            'label' => $label,
            'permissions' => get_role_permissions($key),
        ];
    }
    return $out;
}

function get_all_permission_keys(): array
{
    $all = [];
    foreach (get_all_role_definitions() as $def) {
        foreach ($def['permissions'] as $p) {
            $all[$p] = true;
        }
    }
    $keys = array_keys($all);
    sort($keys);
    return $keys;
}

function resolve_user_access(PDO $pdo, int $userId, string $fallbackRole): array
{
    $roleRows = $pdo->prepare('SELECT role FROM user_roles WHERE user_id = ?');
    $roleRows->execute([$userId]);
    $roles = array_column($roleRows->fetchAll(), 'role');
    if (empty($roles)) {
        $roles = [$fallbackRole];
    }

    $perms = [];
    foreach ($roles as $r) {
        foreach (get_role_permissions($r) as $p) {
            $perms[$p] = true;
        }
    }

    // Add active granular & temporary permissions
    $nowStr = date('Y-m-d H:i:s');
    $permStmt = $pdo->prepare('SELECT permission FROM user_permissions WHERE user_id = ? AND (expires_at IS NULL OR expires_at = "" OR expires_at > ?)');
    $permStmt->execute([$userId, $nowStr]);
    foreach ($permStmt->fetchAll() as $row) {
        $perms[$row['permission']] = true;
    }

    // Check active emergency clinical access
    $emStmt = $pdo->prepare('SELECT MAX(expires_at) FROM emergency_access_logs WHERE user_id = ? AND expires_at > ?');
    $emStmt->execute([$userId, time()]);
    $emergencyExpires = (int)$emStmt->fetchColumn();
    $hasEmergency = $emergencyExpires > 0;
    if ($hasEmergency) {
        $perms['patients.clinical_history'] = true;
        $perms['visits.all_departments'] = true;
        $perms['emergency.active'] = true;
    }

    return [
        'roles' => array_values(array_unique($roles)),
        'permissions' => array_keys($perms),
        'emergency_active' => $hasEmergency,
        'emergency_expires' => $emergencyExpires,
    ];
}

function get_auth_secret(): string
{
    $secretFile = __DIR__ . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . '.secret';
    if (!is_dir(dirname($secretFile))) {
        mkdir(dirname($secretFile), 0775, true);
    }
    if (!file_exists($secretFile)) {
        $secret = bin2hex(random_bytes(32));
        file_put_contents($secretFile, $secret);
        return $secret;
    }
    return trim((string)file_get_contents($secretFile));
}

function base64url_encode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64url_decode(string $data): string
{
    $remainder = strlen($data) % 4;
    if ($remainder) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    return (string)base64_decode(strtr($data, '-_', '+/'));
}

function create_token(PDO $pdo, array $user, int $inactivityMinutes = 60): string
{
    $sid = bin2hex(random_bytes(16));
    $now = time();
    $ttl = max(300, $inactivityMinutes * 60);
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';

    $pdo->prepare('INSERT INTO user_sessions (session_id, user_id, ip_address, last_activity, expires_at) VALUES (?, ?, ?, ?, ?)')
        ->execute([$sid, (int)$user['id'], $ip, $now, $now + $ttl]);

    $payload = [
        'uid' => (int)$user['id'],
        'sid' => $sid,
        'username' => $user['username'],
        'full_name' => $user['full_name'],
        'role' => $user['role'],
        'exp' => $now + (60 * 60 * 24),
    ];
    $encoded = base64url_encode(json_encode($payload, JSON_THROW_ON_ERROR));
    $sig = base64url_encode(hash_hmac('sha256', $encoded, get_auth_secret(), true));
    return $encoded . '.' . $sig;
}

function verify_token(PDO $pdo, ?string $header): ?array
{
    if (!$header || stripos($header, 'Bearer ') !== 0) {
        return null;
    }
    $token = trim(substr($header, 7));
    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        return null;
    }
    [$encoded, $sig] = $parts;
    $expected = base64url_encode(hash_hmac('sha256', $encoded, get_auth_secret(), true));
    if (!hash_equals($expected, $sig)) {
        return null;
    }
    $payload = json_decode(base64url_decode($encoded), true);
    if (!is_array($payload) || ($payload['exp'] ?? 0) < time()) {
        return null;
    }

    $uid = (int)($payload['uid'] ?? 0);
    $uStmt = $pdo->prepare('SELECT id, username, full_name, role, department, is_active FROM users WHERE id = ?');
    $uStmt->execute([$uid]);
    $uRow = $uStmt->fetch();
    if (!$uRow || (int)$uRow['is_active'] !== 1) {
        return null;
    }

    // Enforce server-side inactivity expiration
    $sid = (string)($payload['sid'] ?? '');
    if ($sid !== '') {
        $sStmt = $pdo->prepare('SELECT last_activity, expires_at, revoked FROM user_sessions WHERE session_id = ? AND user_id = ?');
        $sStmt->execute([$sid, $uid]);
        $sess = $sStmt->fetch();
        $now = time();
        if (!$sess || (int)$sess['revoked'] === 1 || $now > (int)$sess['expires_at']) {
            return null;
        }
        $timeoutMin = (int)($pdo->query("SELECT v FROM system_settings WHERE k = 'session_timeout_minutes'")->fetchColumn() ?: 60);
        $ttl = max(300, $timeoutMin * 60);
        if ($now - (int)$sess['last_activity'] >= 20) {
            $pdo->prepare('UPDATE user_sessions SET last_activity = ?, expires_at = ? WHERE session_id = ?')
                ->execute([$now, $now + $ttl, $sid]);
        }
    }

    $access = resolve_user_access($pdo, $uid, (string)$uRow['role']);
    $payload['role'] = $uRow['role'];
    $payload['roles'] = $access['roles'];
    $payload['department'] = $uRow['department'];
    $payload['permissions'] = $access['permissions'];
    $payload['emergency_active'] = $access['emergency_active'];
    $payload['emergency_expires'] = $access['emergency_expires'];
    return $payload;
}

function get_bearer_header(): ?string
{
    if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
        return $_SERVER['HTTP_AUTHORIZATION'];
    }
    if (!empty($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
        return $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
    }
    if (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        foreach ($headers as $k => $v) {
            if (strtolower((string)$k) === 'authorization') {
                return (string)$v;
            }
        }
    }
    return null;
}

function require_auth(PDO $pdo): array
{
    $user = verify_token($pdo, get_bearer_header());
    if (!$user) {
        json_response(['error' => 'Session expired or unauthorized. Please sign in.'], 401);
    }
    return $user;
}

function has_perm(array $user, string $perm): bool
{
    return in_array($perm, $user['permissions'] ?? [], true);
}

function require_perm(array $user, string ...$perms): void
{
    foreach ($perms as $p) {
        if (has_perm($user, $p)) {
            return;
        }
    }
    json_response(['error' => 'Access denied: insufficient role permissions.'], 403);
}
