param(
  [ValidateRange(180,600)][int]$InactivitySeconds = 600,
  [ValidateRange(10,60)][int]$SampleSeconds = 20
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$unity = 'C:\Program Files\Unity\Hub\Editor\6000.3.29f1\Editor\Unity.exe'
if (!(Test-Path -LiteralPath $unity -PathType Leaf)) { throw 'Unity 6000.3.29f1 was not found.' }
if (Get-Process Unity -ErrorAction SilentlyContinue) { throw 'Unity is already running. No build was started.' }
if ((Get-PSDrive C).Free -lt 2GB) { throw 'Less than 2 GiB free on C:. No build was started.' }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$prefix = Join-Path $root "tmp\UnityWebGLMonitored-$stamp"
$output = $prefix
$log = "$prefix.log"
$monitor = "$prefix.monitor.jsonl"
foreach ($path in @($output,$log,$monitor)) {
  if (Test-Path -LiteralPath $path) { throw "Preserving existing path: $path" }
}
$project = Join-Path $root 'UnityVirtualLibrary'
$arguments = @('-batchmode','-quit','-projectPath',"`"$project`"",'-executeMethod',
  'SeatSpaceBuildTools.BuildNavigationWebGL','-logFile',"`"$log`"")
$oldOutput = $env:SEATSPACE_NAVIGATION_OUTPUT
$env:SEATSPACE_NAVIGATION_OUTPUT = $output
$started = Get-Date
$process = $null
$reason = $null
try {
  $process = Start-Process -FilePath $unity -ArgumentList $arguments -WindowStyle Hidden -PassThru
  Write-Output "Unity PID=$($process.Id) staging=$output log=$log monitor=$monitor"
  $lastActivity = Get-Date
  $lastLength = 0L
  $previous = @{}
  $lowMemorySamples = 0
  while (!$process.HasExited) {
    Start-Sleep -Seconds $SampleSeconds
    $now = Get-Date
    $all = @(Get-CimInstance Win32_Process -Property Name,ProcessId,ParentProcessId,CreationDate,KernelModeTime,UserModeTime,ReadTransferCount,WriteTransferCount,WorkingSetSize,ThreadCount)
    $ids = [Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($process.Id)
    do {
      $added = $false
      foreach ($item in $all) {
        if ($ids.Contains([int]$item.ParentProcessId) -and $ids.Add([int]$item.ProcessId)) { $added = $true }
      }
    } while ($added)
    $children = @($all | Where-Object { $ids.Contains([int]$_.ProcessId) })
    $cpuDelta = 0.0
    $ioDelta = 0.0
    $newProcess = $false
    $next = @{}
    $rows = @()
    foreach ($item in $children) {
      $key = "$($item.ProcessId):$($item.CreationDate)"
      $cpu = ([double]$item.KernelModeTime + [double]$item.UserModeTime) / 10000000
      $io = [double]$item.ReadTransferCount + [double]$item.WriteTransferCount
      $next[$key] = @{ cpu=$cpu; io=$io }
      if ($previous.ContainsKey($key)) {
        $cpuDelta += [Math]::Max(0, $cpu - $previous[$key].cpu)
        $ioDelta += [Math]::Max(0, $io - $previous[$key].io)
      } else { $newProcess = $true }
      $waits = @{}
      if ($item.Name -ieq 'cmd.exe' -or $item.Name -ieq 'bee_backend.exe') {
        try {
          foreach ($thread in (Get-Process -Id $item.ProcessId -ErrorAction Stop).Threads) {
            $state = [string]$thread.ThreadState
            if ($state -eq 'Wait') { try { $state += '/' + [string]$thread.WaitReason } catch {} }
            $waits[$state] = 1 + [int]$waits[$state]
          }
        } catch {}
      }
      $rows += @{ name=$item.Name; pid=$item.ProcessId; parent=$item.ParentProcessId; cpuSeconds=[Math]::Round($cpu,2);
        ioBytes=$io; workingSetBytes=$item.WorkingSetSize; threads=$item.ThreadCount; threadStates=$waits }
    }
    $previous = $next
    $length = if (Test-Path -LiteralPath $log) { (Get-Item -LiteralPath $log).Length } else { 0L }
    if ($length -gt $lastLength -or $cpuDelta -ge .1 -or $ioDelta -ge 65536 -or $newProcess) {
      $lastActivity = $now
    }
    $lastLength = $length
    $os = Get-CimInstance Win32_OperatingSystem -Property FreePhysicalMemory,TotalVisibleMemorySize
    $freeMemory = [double]$os.FreePhysicalMemory * 1KB
    $diskFree = (Get-PSDrive C).Free
    $disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" -ErrorAction SilentlyContinue
    $idle = [Math]::Round(($now - $lastActivity).TotalSeconds)
    @{
      time=$now.ToString('o'); logBytes=$length; idleSeconds=$idle; cpuDeltaSeconds=[Math]::Round($cpuDelta,2);
      ioDeltaBytes=$ioDelta; freeDiskBytes=$diskFree; freeMemoryBytes=$freeMemory;
      diskBytesPerSecond=$disk.DiskBytesPersec; diskQueue=$disk.CurrentDiskQueueLength; processes=$rows
    } | ConvertTo-Json -Depth 6 -Compress | Add-Content -LiteralPath $monitor -Encoding utf8
    Write-Output "MONITOR elapsed=$([int]($now-$started).TotalSeconds)s idle=${idle}s log=$length cpuDelta=$([Math]::Round($cpuDelta,2))s ioDelta=$ioDelta freeGiB=$([Math]::Round($diskFree/1GB,1)) processes=$($children.Count)"
    if ($diskFree -lt 2GB) { $reason = '2 GiB disk guard'; break }
    if ($freeMemory -lt 512MB) { $lowMemorySamples++ } else { $lowMemorySamples = 0 }
    if ($lowMemorySamples -ge 3) { $reason = 'sustained low physical memory'; break }
    if ($idle -ge $InactivitySeconds) { $reason = 'sustained inactivity'; break }
  }
  if ($reason -and !$process.HasExited) {
    # Stop only the Unity process created above. Never kill processes by name.
    $process.Kill()
    $process.WaitForExit()
    throw "Stopped owned Unity PID $($process.Id) for $reason. Logs preserved: $log and $monitor"
  }
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "Unity exited with code $($process.ExitCode). Logs: $log and $monitor" }
  Write-Output "Unity exited successfully. Verify staging before promotion: $output"
} catch {
  if ($process -and !$process.HasExited) {
    # A failed monitor must not leave its own batch build running unattended.
    $process.Kill()
    $process.WaitForExit()
  }
  throw
} finally {
  $env:SEATSPACE_NAVIGATION_OUTPUT = $oldOutput
}
