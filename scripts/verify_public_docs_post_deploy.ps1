param(
  [string]$ManifestPath = 'docs-public-manifest.json',
  [string]$OutReportPath = 'docs-public-verification-report.json',
  [int]$TimeoutSec = 20
)

$ErrorActionPreference = 'Stop'

function Test-DnsResolution {
  param([string]$HostName)

  try {
    $records = Resolve-DnsName -Name $HostName -ErrorAction Stop
    $ips = @($records | Where-Object { $_.Type -in @('A', 'AAAA') } | ForEach-Object { $_.IPAddress })
    $cnames = @($records | Where-Object { $_.Type -eq 'CNAME' } | ForEach-Object { $_.NameHost })
    return [pscustomobject]@{
      ok = $true
      addresses = $ips
      cnames = $cnames
      error = ''
    }
  } catch {
    return [pscustomobject]@{
      ok = $false
      addresses = @()
      cnames = @()
      error = $_.Exception.Message
    }
  }
}

function Get-TlsCertificateInfo {
  param([string]$HostName, [int]$Port = 443)

  $tcp = $null
  $ssl = $null
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $tcp.ReceiveTimeout = 10000
    $tcp.SendTimeout = 10000
    $tcp.Connect($HostName, $Port)

    $ssl = New-Object System.Net.Security.SslStream($tcp.GetStream(), $false, ({ $true }))
    $ssl.AuthenticateAsClient($HostName)

    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($ssl.RemoteCertificate)
    return [pscustomobject]@{
      ok = $true
      subject = $cert.Subject
      issuer = $cert.Issuer
      notBeforeUtc = $cert.NotBefore.ToUniversalTime().ToString('o')
      notAfterUtc = $cert.NotAfter.ToUniversalTime().ToString('o')
      thumbprint = $cert.Thumbprint
      expired = ([DateTime]::UtcNow -gt $cert.NotAfter.ToUniversalTime())
      error = ''
    }
  } catch {
    return [pscustomobject]@{
      ok = $false
      subject = ''
      issuer = ''
      notBeforeUtc = ''
      notAfterUtc = ''
      thumbprint = ''
      expired = $true
      error = $_.Exception.Message
    }
  } finally {
    if ($ssl) { $ssl.Dispose() }
    if ($tcp) { $tcp.Close() }
  }
}

function Get-UrlVerification {
  param(
    [pscustomobject]$Entry,
    [int]$TimeoutSec
  )

  $tmpFile = Join-Path $env:TEMP ("sctd-doc-check-" + [Guid]::NewGuid().ToString('N') + '.pdf')
  try {
    $response = Invoke-WebRequest -Uri $Entry.publicUrl -Method Get -TimeoutSec $TimeoutSec -MaximumRedirection 5 -OutFile $tmpFile -ErrorAction Stop

    $finalUri = [string]$response.BaseResponse.ResponseUri
    $statusCode = [int]$response.StatusCode
    $contentType = [string]($response.Headers['Content-Type'] -join ',')
    $contentLengthHeader = [string]($response.Headers['Content-Length'] -join ',')
    $localRedirect = ($finalUri -match '127\.0\.0\.1|localhost')

    $downloadedHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $tmpFile).Hash.ToLowerInvariant()
    $downloadedSize = (Get-Item -LiteralPath $tmpFile).Length

    return [pscustomobject]@{
      documentId = $Entry.documentId
      publicUrl = $Entry.publicUrl
      http200 = ($statusCode -eq 200)
      statusCode = $statusCode
      finalUrl = $finalUri
      contentType = $contentType
      contentLengthHeader = $contentLengthHeader
      localRedirectDetected = $localRedirect
      containsLocalToken = ($Entry.publicUrl -match '127\.0\.0\.1|localhost')
      downloadedSizeBytes = [int64]$downloadedSize
      sha256Expected = [string]$Entry.sha256
      sha256Downloaded = $downloadedHash
      hashMatchesSource = ($downloadedHash -eq [string]$Entry.sha256)
      mimeLooksPdf = ($contentType -match 'application/pdf')
      ok = ($statusCode -eq 200 -and -not $localRedirect -and $contentType -match 'application/pdf' -and $downloadedHash -eq [string]$Entry.sha256)
      error = ''
    }
  } catch {
    return [pscustomobject]@{
      documentId = $Entry.documentId
      publicUrl = $Entry.publicUrl
      http200 = $false
      statusCode = $null
      finalUrl = ''
      contentType = ''
      contentLengthHeader = ''
      localRedirectDetected = $false
      containsLocalToken = ($Entry.publicUrl -match '127\.0\.0\.1|localhost')
      downloadedSizeBytes = 0
      sha256Expected = [string]$Entry.sha256
      sha256Downloaded = ''
      hashMatchesSource = $false
      mimeLooksPdf = $false
      ok = $false
      error = $_.Exception.Message
    }
  } finally {
    if (Test-Path -LiteralPath $tmpFile) {
      Remove-Item -LiteralPath $tmpFile -Force -ErrorAction SilentlyContinue
    }
  }
}

if (-not (Test-Path -LiteralPath $ManifestPath)) {
  throw "Manifest introuvable: $ManifestPath"
}

$manifest = Get-Content -Raw -Encoding UTF8 $ManifestPath | ConvertFrom-Json
if ($manifest -isnot [System.Collections.IEnumerable]) {
  throw 'Le manifeste doit etre un tableau JSON.'
}

$entries = @($manifest)
if ($entries.Count -eq 0) {
  throw 'Le manifeste ne contient aucune entree.'
}

$firstUri = [Uri]$entries[0].publicUrl
$hostName = $firstUri.Host

$dns = Test-DnsResolution -HostName $hostName
$tls = Get-TlsCertificateInfo -HostName $hostName -Port 443

$checks = @()
foreach ($entry in $entries) {
  $checks += Get-UrlVerification -Entry $entry -TimeoutSec $TimeoutSec
}

$summary = [pscustomobject]@{
  checkedAtUtc = [DateTime]::UtcNow.ToString('o')
  host = $hostName
  manifestPath = $ManifestPath
  total = $checks.Count
  okCount = @($checks | Where-Object { $_.ok -eq $true }).Count
  failCount = @($checks | Where-Object { $_.ok -ne $true }).Count
  dnsOk = [bool]$dns.ok
  tlsOk = ([bool]$tls.ok -and -not [bool]$tls.expired)
}

$report = [pscustomobject]@{
  summary = $summary
  dns = $dns
  tls = $tls
  checks = $checks
}

$report | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 $OutReportPath
Write-Output ('REPORT_WRITTEN=' + (Resolve-Path $OutReportPath))
Write-Output ('TOTAL=' + $summary.total)
Write-Output ('OK=' + $summary.okCount)
Write-Output ('FAIL=' + $summary.failCount)
