$ErrorActionPreference = 'Stop'

$src = 'C:\Users\PC\Documents\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE'
$dstRoot = 'C:\Users\PC\Documents\SCTD_BACKUPS'
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$dst = Join-Path $dstRoot "SCTD_MISSION_GLOBAL_$stamp"
$files = @(
  'frontend/js/app.js',
  'backend/products/catalog_service_v1.py',
  'frontend/js/pdf/PdfReportDataV1.js',
  'frontend/js/pdf/PdfReportSectionsV1.js',
  'frontend/js/pdf/PdfReportEngineV1.js'
)

foreach ($rel in $files) {
  $source = Join-Path $src $rel
  $target = Join-Path $dst $rel
  New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
  Copy-Item -LiteralPath $source -Destination $target -Force
}

$info = @"
Date: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
But: Devis editable, documents supplementaires, insertion PDF apres le devis
"@
Set-Content -LiteralPath (Join-Path $dst 'BACKUP_INFO.txt') -Value $info -Encoding UTF8

Write-Output "BACKUP_DIR=$dst"
Write-Output 'FILES_SAUVEGARDES='
$files | ForEach-Object { Write-Output $_ }
