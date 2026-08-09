$ErrorActionPreference = 'Stop'

$dst = 'C:\Users\PC\Documents\SCTD_BACKUPS\SCTD_V40_FROZEN_20260806_152720'
$src = 'C:\Users\PC\Documents\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE'

if (-not (Test-Path -LiteralPath $dst)) {
    throw "Backup path not found: $dst"
}

$manifest = Join-Path $dst 'FROZEN_SHA256_MANIFEST.txt'
$hashLines = New-Object System.Collections.Generic.List[string]
Get-ChildItem -LiteralPath $dst -Recurse -Force -File |
    Where-Object { $_.FullName -ne $manifest } |
    ForEach-Object {
        try {
            $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $_.FullName).Hash
            $rel = $_.FullName.Substring($dst.Length).TrimStart('\\').Replace('\\', '/')
            $hashLines.Add("$hash *$rel") | Out-Null
        } catch {
            # Best effort hash manifest: skip unreadable files
        }
    }
$hashLines | Set-Content -LiteralPath $manifest -Encoding UTF8

$restore = Join-Path $dst 'RESTORE_INSTRUCTIONS.txt'
@(
    '1. Arreter le backend SCTD.',
    '2. Arreter le frontend et le serveur PDF.',
    '3. Renommer le projet actuel (*_OLD).',
    '4. Recopier la sauvegarde figee vers le chemin projet de travail.',
    '5. Restaurer les dependances si necessaire: pip install -r requirements.txt et npm install.',
    '6. Relancer le logiciel (LANCER-SCTD-V40.bat).',
    '7. Verifier l integrite SHA256 avec FROZEN_SHA256_MANIFEST.txt.',
    '8. Ouvrir http://127.0.0.1:8000 .',
    '9. Verifier les pages principales.'
) | Set-Content -LiteralPath $restore -Encoding UTF8

$critical = @(
    'backend/app.py',
    'backend/routes.py',
    'backend/config.py',
    'frontend/js/app.js',
    'frontend/js/pdf-html/SctdPdfViewModel.js',
    '.env',
    'LANCER-SCTD-V40.bat'
)

$rows = foreach ($p in $critical) {
    $srcPath = Join-Path $src ($p.Replace('/', '\\'))
    $dstPath = Join-Path $dst ($p.Replace('/', '\\'))
    [pscustomobject]@{
        path = $p
        source = (Test-Path -LiteralPath $srcPath)
        backup = (Test-Path -LiteralPath $dstPath)
        sameHash = if ((Test-Path -LiteralPath $srcPath) -and (Test-Path -LiteralPath $dstPath)) {
            ((Get-FileHash -Algorithm SHA256 -LiteralPath $srcPath).Hash -eq (Get-FileHash -Algorithm SHA256 -LiteralPath $dstPath).Hash)
        } else {
            $false
        }
    }
}
$criticalPath = Join-Path $dst 'CRITICAL_VERIFICATION.json'
$rows | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $criticalPath -Encoding UTF8

$branch = (git -C $src rev-parse --abbrev-ref HEAD)
$commit = (git -C $src rev-parse HEAD)
$files = Get-ChildItem -LiteralPath $dst -Recurse -Force -File
$dirs = Get-ChildItem -LiteralPath $dst -Recurse -Force -Directory
$size = [int64](($files | Measure-Object Length -Sum).Sum)

$result = [ordered]@{
    backupPath = $dst
    dateTime = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    branch = $branch
    commit = $commit
    backupFileCount = $files.Count
    backupDirCount = $dirs.Count
    backupSizeBytes = $size
    shaManifestPresent = (Test-Path -LiteralPath $manifest)
    restoreInstructionsPresent = (Test-Path -LiteralPath $restore)
    criticalVerificationPresent = (Test-Path -LiteralPath $criticalPath)
    tagRecommended = 'SCTD_V40_FROZEN_' + (Get-Date).ToString('yyyyMMdd')
}
$resultPath = Join-Path $dst 'FREEZE_RESULT.json'
$result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $resultPath -Encoding UTF8

Write-Output "FINALIZE_OK=$dst"
