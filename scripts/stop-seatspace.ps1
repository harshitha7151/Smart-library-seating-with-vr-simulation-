param([ValidateSet('backend','frontend')][string]$Only)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifestPath = Join-Path $root 'tmp\seatspace-processes.json'
if (-not (Test-Path -LiteralPath $manifestPath)) { Write-Host 'No SeatSpace-owned server process manifest was found; nothing was stopped.'; exit 0 }
$parsed = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $manifestPath -Raw)
$entries = if ($parsed -is [System.Array]) { $parsed } else { @($parsed) }
$remaining = @()
foreach ($entry in $entries) {
  if ($Only -and $entry.label -ne $Only) { $remaining += $entry; continue }
  try {
    $process = Get-Process -Id ([int]$entry.processId) -ErrorAction Stop
    $path = $process.Path
    $startedAt = $process.StartTime.ToUniversalTime()
    $expectedAt = if ($entry.startUtc -is [DateTime]) { $entry.startUtc.ToUniversalTime() } else { [DateTime]::Parse([string]$entry.startUtc, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() }
    if ($path -and [IO.Path]::GetFullPath($path) -ieq [IO.Path]::GetFullPath($entry.executable) -and [Math]::Abs(($startedAt - $expectedAt).TotalSeconds) -lt 3) {
      Stop-Process -Id $process.Id -ErrorAction Stop
      Write-Host "Stopped SeatSpace $($entry.label) (PID $($entry.processId))."
    } else { Write-Warning "Skipped PID $($entry.processId): it no longer matches the recorded SeatSpace process."; $remaining += $entry }
  } catch { Write-Warning "SeatSpace $($entry.label) was already stopped or could not be verified: $($_.Exception.Message)"; $remaining += $entry }
}
if ($remaining.Count -gt 0) { ConvertTo-Json -InputObject @($remaining) -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding UTF8 }
else { Remove-Item -LiteralPath $manifestPath -Force }
