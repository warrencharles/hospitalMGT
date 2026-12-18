<?php
declare(strict_types=1);

require_once __DIR__ . '/api.php';

$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Route API requests
if ($uriPath === '/api' || str_starts_with($uriPath, '/api/')) {
    handle_api_request($uriPath, $method);
    exit;
}

// Serve built React SPA from frontend/dist
$distDir = realpath(__DIR__ . '/../frontend/dist');
if ($distDir === false) {
    http_response_code(503);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Frontend build not found. Run npm run build inside frontend/ first.";
    exit;
}

$requestedPath = $uriPath === '/' ? '/index.html' : $uriPath;
$candidate = realpath($distDir . $requestedPath);

// Security check: ensure candidate is inside $distDir
if ($candidate === false || !str_starts_with($candidate, $distDir) || is_dir($candidate)) {
    // SPA fallback to index.html
    $candidate = $distDir . DIRECTORY_SEPARATOR . 'index.html';
}

if (!is_file($candidate)) {
    http_response_code(404);
    echo 'Not Found';
    exit;
}

$ext = strtolower(pathinfo($candidate, PATHINFO_EXTENSION));
$mimeTypes = [
    'html' => 'text/html; charset=utf-8',
    'js'   => 'application/javascript; charset=utf-8',
    'mjs'  => 'application/javascript; charset=utf-8',
    'css'  => 'text/css; charset=utf-8',
    'json' => 'application/json; charset=utf-8',
    'svg'  => 'image/svg+xml',
    'png'  => 'image/png',
    'jpg'  => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'ico'  => 'image/x-icon',
    'woff' => 'font/woff',
    'woff2' => 'font/woff2',
];

header('Content-Type: ' . ($mimeTypes[$ext] ?? 'application/octet-stream'));
header('Content-Length: ' . filesize($candidate));
if ($ext === 'html') {
    header('Cache-Control: no-cache');
} else {
    header('Cache-Control: public, max-age=31536000, immutable');
}
readfile($candidate);
