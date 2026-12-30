$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$unity = 'C:\Program Files\Unity\Hub\Editor\6000.3.29f1\Editor\Unity.exe'
if (!(Test-Path -LiteralPath $unity -PathType Leaf)) { throw 'Unity 6000.3.29f1 was not found.' }
if (Get-Process Unity -ErrorAction SilentlyContinue) { throw 'Unity is already running. Close the project before a batch build.' }
$guard = 2GB
if ((Get-PSDrive C).Free -lt $guard) { throw 'Less than 2 GiB free on C:.' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$output = Join-Path $root "tmp\UnityWebGLNavigation-$stamp"
$log = Join-Path $root "tmp\UnityWebGLNavigation-$stamp.log"
if (Test-Path -LiteralPath $output) { throw 'Staging output already exists.' }
$env:SEATSPACE_NAVIGATION_OUTPUT = $output
$project = Join-Path $root 'UnityVirtualLibrary'
$arguments = @('-batchmode','-quit','-projectPath',"`"$project`"",'-executeMethod','SeatSpaceBuildTools.BuildNavigationWebGL','-logFile',"`"$log`"")
$process = Start-Process -FilePath $unity -ArgumentList $arguments -WindowStyle Hidden -PassThru
Write-Output "Unity build PID $($process.Id); staging $output; log $log"
$lastChange = Get-Date
$lastLength = -1
while (!$process.HasExited) {
  Start-Sleep -Seconds 5
  if ((Get-PSDrive C).Free -lt $guard) {
    $process.Kill()
    throw "Stopped this build at the 2 GiB disk guard. Log: $log"
  }
  $length = if (Test-Path -LiteralPath $log) { (Get-Item -LiteralPath $log).Length } else { 0 }
  if ($length -ne $lastLength) { $lastLength = $length; $lastChange = Get-Date }
  if (((Get-Date) - $lastChange).TotalSeconds -gt 180) {
    $process.Kill()
    throw "Stopped this build after 180 seconds without log progress. Evidence retained at $log"
  }
}
$process.WaitForExit()
if ($process.ExitCode -ne 0) { throw "Unity exited with code $($process.ExitCode). Log: $log" }
Write-Output "Unity exited successfully. Verify build assets and browser before promotion: $output"
