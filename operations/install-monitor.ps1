# Install once under the current Windows account. Does not activate payments.
$ErrorActionPreference = 'Stop'
$name = 'CHIPS - SP3ND read-only check'
$folder = Join-Path $env:LOCALAPPDATA 'CHIPS'
foreach ($required in @('register-response.dpapi', 'agent-public.txt')) {
    if (-not (Test-Path -LiteralPath (Join-Path $folder $required) -PathType Leaf)) {
        throw "Missing CHIPS account configuration"
    }
}
$script = Join-Path $folder 'monitor.py'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'monitor.py') -Destination $script
$python = (Get-Command pythonw.exe -CommandType Application | Select-Object -First 1).Source
$action = New-ScheduledTaskAction -Execute $python -Argument ('-I "' + $script + '"') -WorkingDirectory $folder
$start = (Get-Date).Date.AddHours((Get-Date).Hour+1)
$timer = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 1)
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$options = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Trigger $timer -Principal $principal -Settings $options -Description 'CHIPS prelaunch. Check approved agent, wallet match and order read access hourly. Does not create carts, sign or pay.' | Out-Null
Start-ScheduledTask -TaskName $name
