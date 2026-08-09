$ErrorActionPreference = 'Stop'

$root = 'C:\Users\PC\Documents\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE'
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$dst = Join-Path $root ("backup_targeted_brevo_" + $stamp)

$files = @(
    '.env.example',
    'backend/config.py',
    'backend/models.py',
    'backend/routes.py',
    'backend/schemas.py',
    'frontend/index.html',
    'frontend/js/app.js'
)

New-Item -ItemType Directory -Force -Path $dst | Out-Null

foreach ($rel in $files) {
    $src = Join-Path $root $rel
    if (-not (Test-Path -LiteralPath $src)) {
        continue
    }
    $target = Join-Path $dst $rel
    $targetDir = Split-Path -Parent $target
    New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
    Copy-Item -LiteralPath $src -Destination $target -Force
}

$manifest = Join-Path $dst 'BACKUP_TARGETED_MANIFEST.txt'
$lines = @(
    'MISSION=BREVO_TARGETED_INTEGRATION',
    'CREATED_AT=' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'),
    'SOURCE=' + $root,
    ''
)

foreach ($rel in $files) {
    $src = Join-Path $root $rel
    if (Test-Path -LiteralPath $src) {
        $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $src).Hash
        $lines += ($hash + ' *' + $rel.Replace('\\', '/'))
    } else {
        $lines += ('MISSING *' + $rel.Replace('\\', '/'))
    }
}

$lines | Set-Content -LiteralPath $manifest -Encoding UTF8
Write-Output ("TARGETED_BACKUP_OK=" + $dst)
