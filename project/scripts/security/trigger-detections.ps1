param(
  [string]$BaseUrl = "https://localhost",
  [string]$BuyerCookie = ""
)

$ErrorActionPreference = "Stop"
Write-Host "=== StokVault Detection Demo Trigger ($BaseUrl) ==="
Write-Host "UTC Start: $((Get-Date).ToUniversalTime().ToString('o'))"

# DET-01: Brute-force / credential stuffing
Write-Host "`n[DET-01] Triggering 6 failed login attempts..."
1..6 | ForEach-Object {
  $body = "{`"email`":`"demo-target@contoh.test`",`"password`":`"WrongPass-$_!`"}"
  $code = curl.exe -sk -o NUL -w "%{http_code}" -X POST "$BaseUrl/api/auth/sign-in/email" `
    -H "Content-Type: application/json" `
    -H "User-Agent: StokVault-Demo-BruteForce/1.0" `
    -d $body
  Write-Host "  attempt $_ : HTTP $code"
}

# DET-03: IDOR enumeration sweep
Write-Host "`n[DET-03] Triggering 5 distinct item-ID probes..."
$ids = @(
  "cdemo00000000000000000001",
  "cdemo00000000000000000002",
  "cdemo00000000000000000003",
  "cdemo00000000000000000004",
  "cdemo00000000000000000005"
)
foreach ($id in $ids) {
  if ($BuyerCookie) {
    $code = curl.exe -sk -o NUL -w "%{http_code}" -H "Cookie: $BuyerCookie" "$BaseUrl/api/v1/items/$id"
  } else {
    $code = curl.exe -sk -o NUL -w "%{http_code}" "$BaseUrl/api/v1/items/$id"
  }
  Write-Host "  probe $id : HTTP $code"
}

# DET-04: Injection / traversal / scanner probes
Write-Host "`n[DET-04] Triggering traversal, SQLi pattern, and dotfile probes..."
$probes = @(
  "/.env",
  "/api/v1/products?q=union%20select%201,2,3",
  "/api/v1/products?q=../../etc/passwd",
  "/wp-login.php"
)
foreach ($p in $probes) {
  $code = curl.exe -sk -o NUL -w "%{http_code}" -H "User-Agent: nikto/2.5-demo" "$BaseUrl$p"
  Write-Host "  probe $p : HTTP $code"
}

# DET-02: Optional RBAC 403 probe
if ($BuyerCookie) {
  Write-Host "`n[DET-02] Triggering 3 unauthorized admin endpoint calls..."
  1..3 | ForEach-Object {
    $code = curl.exe -sk -o NUL -w "%{http_code}" -H "Cookie: $BuyerCookie" "$BaseUrl/api/v1/pengguna"
    Write-Host "  rbac probe $_ : HTTP $code"
  }
}

# Benign noise for baseline vs tuned FP demonstration
Write-Host "`n[BENIGN NOISE] Generating legitimate traffic..."
$benign = @(
  "/api/v1/products?q=cotton%20select",
  "/api/v1/products?q=union%20towel",
  "/favicon.ico",
  "/favicon.ico",
  "/favicon.ico"
)
foreach ($b in $benign) {
  $code = curl.exe -sk -o NUL -w "%{http_code}" -H "User-Agent: Mozilla/5.0 Demo" "$BaseUrl$b"
  Write-Host "  benign $b : HTTP $code"
}

Write-Host "`nUTC End: $((Get-Date).ToUniversalTime().ToString('o'))"
