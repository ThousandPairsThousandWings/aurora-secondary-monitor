# AURORA sensor bridge
# Emits one compact JSON object per sample on stdout.
# Uses Windows performance counters only: no administrator rights required.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Test-CounterSet([string]$name) {
  try {
    $null = Get-Counter -ListSet $name -ErrorAction Stop
    return $true
  } catch {
    return $false
  }
}

$paths = @()
$hasGpu = Test-CounterSet 'GPU Engine'
if ($hasGpu) { $paths += '\GPU Engine(*engtype_3d*)\Utilization Percentage' }
$hasThermal = Test-CounterSet 'Thermal Zone Information'
if ($hasThermal) { $paths += '\Thermal Zone Information(*)\Temperature' }
$hasNet = Test-CounterSet 'Network Interface'
if ($hasNet) {
  $paths += '\Network Interface(*)\Bytes Received/sec'
  $paths += '\Network Interface(*)\Bytes Sent/sec'
}
$hasDisk = Test-CounterSet 'PhysicalDisk'
if ($hasDisk) {
  $paths += '\PhysicalDisk(_Total)\Disk Read Bytes/sec'
  $paths += '\PhysicalDisk(_Total)\Disk Write Bytes/sec'
}

$seq = 0
while ($true) {
  $started = [DateTime]::UtcNow
  $seq++
  $payload = [ordered]@{
    seq = $seq
    ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    gpu3d = $null
    cpuTemp = $null
    cpuTempRaw = $null
    diskRead = 0
    diskWrite = 0
    netRx = 0
    netTx = 0
    adapters = @()
    available = [ordered]@{
      gpu = [bool]$hasGpu
      thermal = [bool]$hasThermal
      network = [bool]$hasNet
      disk = [bool]$hasDisk
    }
    error = $null
  }

  if ($paths.Count -gt 0) {
    try {
      $sample = Get-Counter -Counter $paths -SampleInterval 1 -MaxSamples 1 -ErrorAction Stop
      $adapterMap = @{}
      $gpuTotal = 0.0
      $thermalMax = $null
      foreach ($counter in $sample.CounterSamples) {
        $path = [string]$counter.Path
        $lower = $path.ToLowerInvariant()
        $value = 0.0
        if ($null -ne $counter.CookedValue) {
          try { $value = [double]$counter.CookedValue } catch { $value = 0.0 }
        }
        if ($lower -match 'gpu engine.*utilization') {
          $gpuTotal += $value
        } elseif ($lower -match 'thermal zone information.*temperature') {
          if ($null -eq $thermalMax -or $value -gt $thermalMax) { $thermalMax = $value }
        } elseif ($lower -match 'physicaldisk\(_total\).*disk read bytes') {
          $payload.diskRead += $value
        } elseif ($lower -match 'physicaldisk\(_total\).*disk write bytes') {
          $payload.diskWrite += $value
        } elseif ($lower -match 'network interface.*bytes (received|sent)/sec') {
          $instance = [string]$counter.InstanceName
          if ($instance -match 'isatap|loopback|teredo|pseudo|bluetooth') { continue }
          if (-not $adapterMap.ContainsKey($instance)) {
            $adapterMap[$instance] = @{ name = $instance; rx = 0.0; tx = 0.0 }
          }
          if ($lower -match 'bytes received') { $adapterMap[$instance].rx += $value }
          else { $adapterMap[$instance].tx += $value }
        }
      }
      if ($hasGpu) { $payload.gpu3d = [math]::Round([math]::Min(100.0, $gpuTotal), 1) }
      if ($null -ne $thermalMax) {
        $payload.cpuTempRaw = [math]::Round($thermalMax, 2)
        $celsius = if ($thermalMax -gt 200) { $thermalMax - 273.15 } else { $thermalMax }
        if ($celsius -gt 0 -and $celsius -lt 130) {
          $payload.cpuTemp = [math]::Round($celsius, 1)
        }
      }
      $adapters = @(
        $adapterMap.Values |
          ForEach-Object { [pscustomobject]@{ name = $_.name; rx = $_.rx; tx = $_.tx } } |
          Sort-Object -Property rx -Descending
      )
      $payload.adapters = $adapters
      $totalRx = 0.0
      $totalTx = 0.0
      foreach ($adapter in $adapters) {
        $totalRx += [double]$adapter.rx
        $totalTx += [double]$adapter.tx
      }
      $payload.netRx = [math]::Round($totalRx, 1)
      $payload.netTx = [math]::Round($totalTx, 1)
    } catch {
      $payload.error = [string]$_.Exception.Message
    }
  }

  try {
    $json = $payload | ConvertTo-Json -Compress -Depth 4
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
  } catch { }

  $spent = ([DateTime]::UtcNow - $started).TotalMilliseconds
  if ($spent -lt 900) { Start-Sleep -Milliseconds ([int](900 - $spent)) }
}
