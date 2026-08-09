$ErrorActionPreference = 'Stop'

$src = 'C:\Users\PC\Documents\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE'
$backupRoot = 'C:\Users\PC\Documents\SCTD_BACKUPS'

$now = Get-Date
$stamp = $now.ToString('yyyyMMdd_HHmmss')
$tagDate = $now.ToString('yyyyMMdd')
$backupName = "SCTD_V40_FROZEN_$stamp"
$dst = Join-Path $backupRoot $backupName

$excludeDirNames = @('node_modules', '__pycache__', '.pytest_cache', 'temp')
$excludePathTokens = @('\backup_after_', '\restore_', '\diagnostic_backup_', '\SCTD_BACKUPS\', '\logs\')
$exclusionsLine = 'node_modules; __pycache__; .pytest_cache; temp; logs; backup_after_*; restore_*; diagnostic_backup_*'

function Test-Excluded([string]$fullPath) {
    $p = $fullPath.ToLowerInvariant()
    foreach ($name in $excludeDirNames) {
        $pattern = '\\' + [regex]::Escape($name.ToLowerInvariant()) + '(\\|$)'
        if ($p -match $pattern) { return $true }
    }
    foreach ($token in $excludePathTokens) {
        if ($p.Contains($token.ToLowerInvariant())) { return $true }
    }
    return $false
}

if (-not (Test-Path -LiteralPath $src)) {
    throw "Source path not found: $src"
}
New-Item -ItemType Directory -Force -Path $backupRoot | Out-Null
New-Item -ItemType Directory -Force -Path $dst | Out-Null

$branch = (git -C $src rev-parse --abbrev-ref HEAD)
$commit = (git -C $src rev-parse HEAD)
$gitStatus = @(git -C $src status --porcelain=v1)
$gitIgnored = @(git -C $src status --ignored --porcelain=v1 | Where-Object { $_ -like '!!*' })
$modifiedTracked = @($gitStatus | Where-Object { $_ -notlike '??*' -and $_ -ne '' })
$untracked = @($gitStatus | Where-Object { $_ -like '??*' })

$sourceSizeBytes = [int64]((Get-ChildItem -LiteralPath $src -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum)

$sourceFiles = Get-ChildItem -LiteralPath $src -Recurse -Force -File -ErrorAction SilentlyContinue
$filesToCopy = @($sourceFiles | Where-Object { -not (Test-Excluded $_.FullName) })

foreach ($file in $filesToCopy) {
    $rel = $file.FullName.Substring($src.Length).TrimStart('\\')
    $target = Join-Path $dst $rel
    $targetDir = Split-Path -Parent $target
    if (-not (Test-Path -LiteralPath $targetDir)) {
        New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
    }
    Copy-Item -LiteralPath $file.FullName -Destination $target -Force
}

$dstFiles = Get-ChildItem -LiteralPath $dst -Recurse -Force -File
$dstDirs = Get-ChildItem -LiteralPath $dst -Recurse -Force -Directory
$backupSizeBytes = [int64](($dstFiles | Measure-Object Length -Sum).Sum)

$versionTxt = Join-Path $dst 'FROZEN_VERSION_INFO.txt'
$versionHeader = @(
    'nom_projet: SCTD Solar Study Pro V40',
    'version: ' + ((Get-Content -LiteralPath (Join-Path $src 'VERSION.txt') -ErrorAction SilentlyContinue | Select-Object -First 1) -as [string]),
    'date_heure: ' + $now.ToString('yyyy-MM-dd HH:mm:ss'),
    'chemin_source: ' + $src,
    'branche_git: ' + $branch,
    'commit_courant: ' + $commit,
    'etat_git: tracked_modified=' + $modifiedTracked.Count + '; untracked=' + $untracked.Count + '; ignored=' + $gitIgnored.Count,
    'taille_sauvegarde_bytes: ' + $backupSizeBytes,
    'nombre_fichiers: ' + $dstFiles.Count,
    'nombre_dossiers: ' + $dstDirs.Count,
    'exclusions: ' + $exclusionsLine,
    '',
    'VERSION FIGEE - NE PAS MODIFIER',
    '',
    'Fonctionnalites validees:',
    '- navigation',
    '- page client',
    '- remplissage automatique',
    '- parser centralise',
    '- produits',
    '- catalogue',
    '- devis',
    '- documents supplementaires',
    '- generation PDF',
    '- liens Google Drive documentaires',
    '- Google Maps',
    '- Roof V41',
    '- Panels V41',
    '- calepinage',
    '- projection selon pente',
    '- multi-toitures',
    '- DP Mairie dans son etat actuel',
    '- CRM dans son etat actuel',
    '- base de donnees actuelle'
)
$versionHeader | Set-Content -LiteralPath $versionTxt -Encoding UTF8

$manifestPath = Join-Path $dst 'FROZEN_SHA256_MANIFEST.txt'
$hashFiles = Get-ChildItem -LiteralPath $dst -Recurse -Force -File | Where-Object { $_.FullName -ne $manifestPath }
$hashLines = foreach ($file in $hashFiles) {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash
    $rel = $file.FullName.Substring($dst.Length).TrimStart('\\').Replace('\\', '/')
    "$hash *$rel"
}
$hashLines | Set-Content -LiteralPath $manifestPath -Encoding UTF8

$restorePath = Join-Path $dst 'RESTORE_INSTRUCTIONS.txt'
@(
    '1. Arreter le backend SCTD.',
    '2. Arreter le frontend et le serveur PDF.',
    '3. Renommer le projet actuel (ex: *_OLD).',
    '4. Recopier la sauvegarde figee vers le chemin projet de travail.',
    '5. Restaurer les dependances si necessaire: pip install -r requirements.txt et npm install.',
    '6. Relancer le logiciel (LANCER-SCTD-V40.bat).',
    '7. Verifier l integrite SHA256 avec FROZEN_SHA256_MANIFEST.txt.',
    '8. Ouvrir http://127.0.0.1:8000 .',
    '9. Verifier les pages principales.'
) | Set-Content -LiteralPath $restorePath -Encoding UTF8

$freezeRootFile = Join-Path $src 'VERSION_FROZEN.md'
@(
    '# VERSION FROZEN',
    '',
    'Cette version est la reference stable.',
    'Aucun changement ne doit etre fait sans creer d abord une nouvelle sauvegarde.',
    'Tout futur developpement doit partir d une nouvelle branche ou d une copie de travail.',
    'La sauvegarde figee ne doit jamais etre utilisee comme dossier de developpement.'
) | Set-Content -LiteralPath $freezeRootFile -Encoding UTF8

$critical = @(
    'backend\\app.py',
    'backend\\routes.py',
    'backend\\config.py',
    'frontend\\js\\app.js',
    'backend\\products\\catalog_service_v1.py',
    '.env',
    'LANCER-SCTD-V40.bat'
)
$panelMgr = Get-ChildItem -LiteralPath $src -Recurse -File -Filter 'PanelV41Manager.js' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($panelMgr) { $critical += $panelMgr.FullName.Substring($src.Length).TrimStart('\\') }
$panelCtl = Get-ChildItem -LiteralPath $src -Recurse -File -Filter 'PanelV41Controller.js' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($panelCtl) { $critical += $panelCtl.FullName.Substring($src.Length).TrimStart('\\') }
$pdfVm = Get-ChildItem -LiteralPath $src -Recurse -File -Filter 'SctdPdfViewModel.js' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($pdfVm) { $critical += $pdfVm.FullName.Substring($src.Length).TrimStart('\\') }
$dbFile = Get-ChildItem -LiteralPath $src -Recurse -File -Filter 'sctd_solar_study.db' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($dbFile) { $critical += $dbFile.FullName.Substring($src.Length).TrimStart('\\') }
$critical = $critical | Select-Object -Unique

$verifyRows = foreach ($rel in $critical) {
    $s = Join-Path $src $rel
    $d = Join-Path $dst $rel
    $existsSrc = Test-Path -LiteralPath $s
    $existsDst = Test-Path -LiteralPath $d
    $same = $false
    if ($existsSrc -and $existsDst) {
        $same = ((Get-FileHash -Algorithm SHA256 -LiteralPath $s).Hash -eq (Get-FileHash -Algorithm SHA256 -LiteralPath $d).Hash)
    }
    [pscustomobject]@{ path = $rel; source = $existsSrc; backup = $existsDst; sameHash = $same }
}
$verifyPath = Join-Path $dst 'CRITICAL_VERIFICATION.json'
$verifyRows | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $verifyPath -Encoding UTF8

$result = [ordered]@{
    backupPath = $dst
    backupName = $backupName
    dateTime = $now.ToString('yyyy-MM-dd HH:mm:ss')
    sourcePath = $src
    branch = $branch
    commit = $commit
    gitModifiedTracked = $modifiedTracked.Count
    gitUntracked = $untracked.Count
    gitIgnored = $gitIgnored.Count
    sourceSizeBytes = $sourceSizeBytes
    backupSizeBytes = $backupSizeBytes
    backupFileCount = $dstFiles.Count
    backupDirCount = $dstDirs.Count
    exclusions = $exclusionsLine
    shaManifestPresent = (Test-Path -LiteralPath $manifestPath)
    versionInfoPresent = (Test-Path -LiteralPath $versionTxt)
    restoreInstructionsPresent = (Test-Path -LiteralPath $restorePath)
    criticalVerificationPresent = (Test-Path -LiteralPath $verifyPath)
    tagRecommended = "SCTD_V40_FROZEN_$tagDate"
}
$resultPath = Join-Path $dst 'FREEZE_RESULT.json'
$result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $resultPath -Encoding UTF8

Write-Output "FREEZE_OK=$dst"
