$ErrorActionPreference = 'Stop'

function Get-CanonicalPath([string]$Path) {
  return [System.IO.Path]::GetFullPath($Path).TrimEnd('\')
}

function Add-Unique([System.Collections.Generic.List[string]]$List, [string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value)) { return }
  if (-not $List.Contains($Value)) { [void]$List.Add($Value) }
}

$scriptRoot = Get-Location
$source = Get-CanonicalPath($scriptRoot.Path)
$backupRoot = Get-CanonicalPath((Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SCTD_BACKUPS'))
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$destination = Get-CanonicalPath((Join-Path $backupRoot "SCTD_V40_STABLE_$stamp"))

if ($source -like '*\backup_*' -or $source -like '*\restore_*') {
  throw "SOURCE_PROJECT invalide: la racine source ne doit pas etre un dossier backup_* ou restore_*."
}

if (
  $destination.StartsWith($source + '\', [System.StringComparison]::OrdinalIgnoreCase) -or
  $source.StartsWith($destination + '\', [System.StringComparison]::OrdinalIgnoreCase) -or
  $source -eq $destination
) {
  throw "Destination de sauvegarde invalide : risque de copie recursive."
}

New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
New-Item -ItemType Directory -Path $destination -Force | Out-Null

$sourceChildren = Get-ChildItem -LiteralPath $source -Force
$excludedDirectories = [System.Collections.Generic.List[string]]::new()
foreach ($name in @('.git', '.pytest_cache', '__pycache__', 'node_modules', 'temp', 'logs', 'debug', '.checkpoint', 'SCTD_BACKUPS')) {
  Add-Unique $excludedDirectories (Join-Path $source $name)
}
foreach ($child in $sourceChildren) {
  if ($child.PSIsContainer -and $child.Name -match '^(backup_|restore_|diagnostic_backup_|stable_backup_)') {
    Add-Unique $excludedDirectories $child.FullName
  }
}

$excludedDirectories = @($excludedDirectories | Sort-Object -Unique)

$backupInfo = @"
Nom :
SCTD Solar Study Pro V40 - sauvegarde stable

Date et heure :
$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')

Chemin source :
$source

Chemin destination :
$destination

Etat utilisateur :
Le logiciel a ete teste manuellement et son fonctionnement actuel est considere comme bon avant l'ajout des fonctions suivantes :
- amelioration de l edition du devis ;
- documents supplementaires ;
- insertion des ressources apres le devis.

Fonctionnalites presentes a cet instant :
- navigation operationnelle ;
- catalogue produits accessible ;
- remplissage automatique simplifie ;
- calepinage V41 ;
- projection des panneaux selon la pente en cours de validation ;
- generation PDF en cours de correction ;
- bouton PDF unique en cours de mise en place.

Branche Git courante :
$(git -C $source branch --show-current 2>$null)

Commit courant :
$(git -C $source rev-parse --short HEAD 2>$null)

Fichiers actuellement modifies dans Git :
$(git -C $source status --short 2>$null)

Version Python :
$(python --version 2>&1)

Version Node.js :
$(node --version 2>&1)
"@

Set-Content -LiteralPath (Join-Path $destination 'BACKUP_INFO.txt') -Value $backupInfo -Encoding UTF8

$robocopyArgs = @(
  $source,
  $destination,
  '/E',
  '/COPY:DAT',
  '/DCOPY:DAT',
  '/R:2',
  '/W:2',
  '/XJ',
  '/FFT'
)
foreach ($dir in $excludedDirectories) {
  $robocopyArgs += '/XD'
  $robocopyArgs += $dir
}

& robocopy @robocopyArgs | Out-Host
$rc = $LASTEXITCODE
if ($rc -ge 8) {
  throw "Robocopy a echoue avec le code $rc."
}

$files = Get-ChildItem -LiteralPath $destination -File -Recurse -Force
$fileCount = ($files | Measure-Object).Count
$totalBytes = ($files | Measure-Object -Property Length -Sum).Sum

$checks = @(
  (Test-Path (Join-Path $destination 'backend\app.py')),
  (Test-Path (Join-Path $destination 'backend\routes.py')),
  (Test-Path (Join-Path $destination 'frontend\index.html')),
  (Test-Path (Join-Path $destination 'frontend\js\app.js')),
  (Test-Path (Join-Path $destination 'pdf-server\server.js')),
  (Test-Path (Join-Path $destination 'database\sctd_solar_study.db')),
  (Test-Path (Join-Path $destination 'BACKUP_INFO.txt'))
)
if ($checks -contains $false) {
  throw 'Verification d integrite echouee: un fichier requis est manquant.'
}

if (Get-ChildItem -LiteralPath $destination -Directory -Recurse -Force | Where-Object { $_.Name -like 'node_modules' -or $_.Name -like 'backup_*' }) {
  throw 'Verification d integrite echouee: exclusion node_modules/backup_* non respectee.'
}

$hashTargets = @(
  'backend\app.py',
  'backend\routes.py',
  'frontend\index.html',
  'frontend\js\app.js',
  'pdf-server\server.js',
  'database\sctd_solar_study.db'
)
$hashReport = foreach ($rel in $hashTargets) {
  $srcFile = Join-Path $source $rel
  $dstFile = Join-Path $destination $rel
  $srcHash = (Get-FileHash -LiteralPath $srcFile -Algorithm SHA256).Hash
  $dstHash = (Get-FileHash -LiteralPath $dstFile -Algorithm SHA256).Hash
  if ($srcHash -ne $dstHash) {
    throw "Hash mismatch pour $rel"
  }
  [pscustomobject]@{
    File = $rel
    Source = $srcHash
    Backup = $dstHash
  }
}

$info = [pscustomobject]@{
  source = $source
  destination = $destination
  files = $fileCount
  totalBytes = $totalBytes
  robocopyExitCode = $rc
  excludedDirectories = $excludedDirectories
  hashes = $hashReport
}
$info | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $destination 'backup_report.json') -Encoding UTF8

Write-Output "SOURCE_PROJECT=$source"
Write-Output "BACKUP_DESTINATION=$destination"
Write-Output "FILES_COPIED=$fileCount"
Write-Output "TOTAL_BYTES=$totalBytes"
Write-Output "ROBOCOPY_EXIT_CODE=$rc"
Write-Output "BACKUP_INFO_PATH=$(Join-Path $destination 'BACKUP_INFO.txt')"
Write-Output "REPORT_PATH=$(Join-Path $destination 'backup_report.json')"
Write-Output "HASH_CHECK=OK"
