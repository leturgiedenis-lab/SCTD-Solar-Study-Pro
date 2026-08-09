$ErrorActionPreference = 'Stop'

$baseUrl = 'https://docs.sctd-industries.fr'
$catalogPath = 'database/products/catalog.json'
$outPath = 'docs-public-manifest.json'

$publicPathById = @{
  'utilisation-d-une-centrale-solaire-photovoltaique' = '/guides/guide-pratique-solaire-photovoltaique.pdf'
  'guide-onduleur-deye-hybride' = '/onduleurs/guide-deye-hybride.pdf'
  'onduleur-centralise-ou-micro-onduleur' = '/onduleurs/onduleur-centralise-ou-micro-onduleur.pdf'
  'pack-serenite-restez-couvert-sur-les-pertes-financi-res' = '/sav/pack-serenite-pertes-financieres.pdf'
  'guide-des-garanties' = '/garanties/guide-des-garanties.pdf'
  'evolution-batterie-de-votre-installation' = '/batteries/evolution-batterie-installation.pdf'
}

$catalog = Get-Content -Raw -Encoding UTF8 $catalogPath | ConvertFrom-Json
$entries = New-Object System.Collections.Generic.List[object]

foreach ($p in $catalog.products) {
  if ($p.isResource -ne $true) {
    continue
  }
  if ($p.active -ne $true) {
    continue
  }

  $documentId = [string]$p.productId
  if ([string]::IsNullOrWhiteSpace($documentId)) {
    continue
  }

  $sourcePath = "database/products/resources/$documentId/datasheet.pdf"
  if (-not (Test-Path -LiteralPath $sourcePath)) {
    continue
  }

  $file = Get-Item -LiteralPath $sourcePath
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $sourcePath).Hash.ToLowerInvariant()

  $publicPath = $publicPathById[$documentId]
  if ([string]::IsNullOrWhiteSpace($publicPath)) {
    $publicPath = '/guides/' + (($documentId -replace '[^a-z0-9-]', '-') + '.pdf')
  }

  $entry = [ordered]@{
    documentId = $documentId
    title = [string]$p.designation
    sourcePath = $sourcePath
    publicPath = $publicPath
    publicUrl = ($baseUrl + $publicPath)
    mimeType = 'application/pdf'
    sizeBytes = [int64]$file.Length
    sha256 = $hash
    active = [bool]$p.active
  }

  $entries.Add([pscustomobject]$entry)
}

$entries | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 $outPath
Write-Output ('MANIFEST_WRITTEN=' + (Resolve-Path $outPath))
Write-Output ('ENTRY_COUNT=' + $entries.Count)
