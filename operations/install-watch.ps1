# Standalone public-address watcher. No checkout task or signing material.
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'CHIPS\purchase'
$address = (Get-Content -LiteralPath (Join-Path $folder 'address.txt') -Raw).Trim()
if ($address -notmatch '^[1-9A-HJ-NP-Za-km-z]{32,44}$') {throw 'Invalid purchasing wallet address'}
$policy = Join-Path $folder 'policy.local.json'
if (!(Test-Path -LiteralPath $policy)) {
  $config=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'config.example.json') -Raw | ConvertFrom-Json
  $config.treasury=$address
  $config.minClaimLamports=100000
  $config.reserveLamports=5000000
  $config.minCheckout=1
  [System.IO.File]::WriteAllText($policy,($config|ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
}
$node=(Get-Command node.exe -CommandType Application|Select-Object -First 1).Source
$watcher=Join-Path $PSScriptRoot 'watch.mjs'
& $node $watcher --probe
if($LASTEXITCODE -ne 0){ throw 'Observation preflight failed' }
$script=Join-Path $folder 'observe.pyw'
$nodeJson=ConvertTo-Json $node -Compress
$watchJson=ConvertTo-Json $watcher -Compress
$source=@"
import subprocess,sys
try:
    result=subprocess.run([$nodeJson, $watchJson], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=55, creationflags=subprocess.CREATE_NO_WINDOW)
    sys.exit(result.returncode)
except (OSError,subprocess.TimeoutExpired):
    sys.exit(2)
"@
[System.IO.File]::WriteAllText($script,$source,[Text.UTF8Encoding]::new($false))
$python=(Get-Command pythonw.exe -CommandType Application | Select-Object -First 1).Source
$name='CHIPS - purchase wallet read-only'
$action=New-ScheduledTaskAction -Execute $python -Argument ('-I "'+$script+'"') -WorkingDirectory $folder
$timer=New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 1)
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$options=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Trigger $timer -Principal $principal -Settings $options -Description 'Read finalized CHIPS SOL deposits. No orders, payments, private keys or claims.' -Force|Out-Null
Start-ScheduledTask -TaskName $name
