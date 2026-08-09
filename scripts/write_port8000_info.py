from pathlib import Path
import json
import subprocess

ROOT = Path(__file__).resolve().parents[1]
out = ROOT / 'temp' / 'port8000_info.json'
out.parent.mkdir(parents=True, exist_ok=True)
cmd = [
    'powershell', '-NoProfile', '-Command',
    "$conn = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($conn) { $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue; [pscustomobject]@{ pid=$conn.OwningProcess; processName=$proc.ProcessName; path=$proc.Path } | ConvertTo-Json -Compress } else { '{\"pid\":null}' }"
]
result = subprocess.run(cmd, capture_output=True, text=True, check=False)
out.write_text(result.stdout.strip() or '{"pid": null}', encoding='utf-8')
print(out)
